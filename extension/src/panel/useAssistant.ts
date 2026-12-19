import { useCallback, useEffect, useRef, useState } from 'react'
import type { SerializableField, SerializableForm } from '../shared/browser/forms'
import type { FillResult, FillValue } from '../shared/browser/fill'
import { SpeechInput, type SttState } from '../shared/speech/stt'
import { SpeechOutput } from '../shared/speech/tts'
import { ConversationMachine, type Event, type State } from '../shared/conversation/machine'
import { validateAnswer } from '../shared/conversation/validate'
import { interpretStub, interpretConfirmationStub, type Interpretation } from '../shared/conversation/stub'

export type AssistantPhase =
  | 'idle'
  | 'detecting'
  | 'announcing'
  | 'listening'
  | 'working'
  | 'reviewing'
  | 'awaiting'
  | 'completed'
  | 'cancelled'
  | 'error'

export function phaseFor(state: State): AssistantPhase {
  switch (state) {
    case 'IDLE':
      return 'idle'
    case 'DETECTING_FORM':
    case 'ANALYZING_FORM':
      return 'detecting'
    case 'ANNOUNCING_FIELD':
      return 'announcing'
    case 'LISTENING':
      return 'listening'
    case 'REVIEWING_FORM':
      return 'reviewing'
    case 'AWAITING_SUBMISSION_CONFIRMATION':
      return 'awaiting'
    case 'COMPLETED':
      return 'completed'
    case 'CANCELLED':
      return 'cancelled'
    case 'ERROR':
      return 'error'
    default:
      return 'working'
  }
}

export interface ChatEntry {
  id: number
  role: 'assistant' | 'user' | 'system'
  text: string
}

interface Session {
  form: SerializableForm
  fields: SerializableField[]
  filled: Set<string>
  skipped: Set<string>
  index: number
}

interface PendingAnswer {
  field: SerializableField
  text: string
}

interface FieldValue {
  key: string
  label: string
  value: string
}

let entryId = 0

export function useAssistant() {
  const machineRef = useRef(new ConversationMachine())
  const [machineState, setMachineState] = useState<State>('IDLE')
  const [chat, setChat] = useState<ChatEntry[]>([])
  const [sttState, setSttState] = useState<SttState>('idle')
  const [ttsSpeaking, setTtsSpeaking] = useState(false)
  const [ttsPaused, setTtsPaused] = useState(false)
  const [rate, setRate] = useState(1)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [micDenied, setMicDenied] = useState(false)
  const [interim, setInterim] = useState('')

  const sessionRef = useRef<Session | null>(null)
  const pendingAnswerRef = useRef<PendingAnswer | null>(null)
  const lastPendingRef = useRef<PendingAnswer | null>(null)
  const sttRef = useRef<SpeechInput | null>(null)
  const ttsRef = useRef<SpeechOutput | null>(null)
  const runIdRef = useRef(0)
  const machineStateRef = useRef<State>('IDLE')

  const phase = phaseFor(machineState)

  const push = useCallback((role: ChatEntry['role'], text: string) => {
    setChat((c) => [...c, { id: ++entryId, role, text }])
  }, [])

  const speak = useCallback(async (text: string) => {
    await ttsRef.current?.speak(text)
  }, [])

  const send = useCallback(
    <T,>(message: object): Promise<T> =>
      new Promise((resolve, reject) => {
        chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
          if (!tab?.id) return reject(new Error('No active tab'))
          chrome.tabs.sendMessage(tab.id, message, (response) => {
            if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message))
            resolve(response as T)
          })
        })
      }),
    [],
  )

  const alive = useCallback((runId: number) => runId === runIdRef.current, [])

  /** Dispatch an event, update UI state, and run the entry side-effects for the new state. */
  const go = useCallback(
    (event: Event) => {
      const result = machineRef.current.dispatch(event)
      if (!result.ok) {
        console.warn('[vffa] invalid transition', machineRef.current.state, event)
        return
      }
      machineStateRef.current = result.to
      setMachineState(result.to)
      void enter(result.to)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const nextField = useCallback((): SerializableField | null => {
    const s = sessionRef.current
    if (!s) return null
    while (s.index < s.fields.length) {
      const f = s.fields[s.index]
      if (!s.filled.has(f.key) && !s.skipped.has(f.key)) return f
      s.index++
    }
    return null
  }, [])

  const announceText = useCallback((field: SerializableField) => {
    const req = field.required ? ' (required)' : ''
    const opts =
      field.options.length > 1
        ? ` Options: ${field.options.map((o) => o.label).join(', ')}.`
        : ''
    return `Next question: ${field.label}${req}.${opts} Your answer?`
  }, [])

  const enter = useCallback(
    async (state: State) => {
      const runId = runIdRef.current
      const machine = machineRef.current

      switch (state) {
        case 'DETECTING_FORM': {
          push('system', 'Looking for a form on this page…')
          try {
            const forms = await send<SerializableForm[] | { error: string }>({ type: 'GET_FORMS' })
            if (!alive(runId)) return
            if (!Array.isArray(forms)) throw new Error(forms.error)
            const form = forms[0]
            if (!form || form.fields.length === 0) {
              push('assistant', 'No supported form found on this page.')
              go('NO_FORM')
              return
            }
            sessionRef.current = {
              form,
              fields: form.fields,
              filled: new Set(),
              skipped: new Set(),
              index: 0,
            }
            setProgress({ done: 0, total: form.fields.length })
            push('system', `Found form "${form.id}" with ${form.fields.length} fields.`)
            go('FORM_FOUND')
          } catch (e) {
            if (!alive(runId)) return
            push('system', `Could not reach the page: ${String(e)}`)
            go('SPEECH_ERROR')
          }
          return
        }

        case 'ANALYZING_FORM': {
          go('ANALYSIS_DONE')
          return
        }

        case 'ANNOUNCING_FIELD': {
          const s = sessionRef.current
          const field = nextField()
          if (!s || !field) {
            go('ALL_FIELDS_DONE')
            return
          }
          const msg = announceText(field)
          push('assistant', msg)
          await speak(msg)
          if (!alive(runId)) return
          go('SPEECH_DONE')
          return
        }

        case 'LISTENING': {
          sttRef.current?.start()
          return
        }

        case 'INTERPRETING_RESPONSE': {
          const pending = pendingAnswerRef.current
          pendingAnswerRef.current = null
          if (!pending) {
            go('SPEECH_ERROR')
            return
          }
          // STUB: Phase 4 replaces interpretStub with the LLM interpreter.
          const interp = interpretStub(pending.text, pending.field)
          if (interp.intent === 'command' && interp.command) {
            await runCommand(interp.command, pending.field)
            return
          }
          go('INTERPRETATION_DONE')
          return
        }

        case 'VALIDATING_RESPONSE': {
          const pending = lastPendingRef.current
          if (!pending) {
            go('SPEECH_ERROR')
            return
          }
          const result = validateAnswer(pending.field, pending.text)
          if (!result.ok) {
            const msg = `Sorry, ${result.reason ?? 'that answer did not work'}. ${announceText(pending.field)}`
            push('assistant', msg)
            await speak(msg)
            if (!alive(runId)) return
            go('INVALID')
          } else {
            go('VALID')
          }
          return
        }

        case 'FILLING_FIELD': {
          const s = sessionRef.current
          const pending = lastPendingRef.current
          if (!s || !pending) {
            go('SPEECH_ERROR')
            return
          }
          const value: FillValue = pending.field.kind === 'checkbox' ? [pending.text] : pending.text
          try {
            const res = await send<FillResult>({
              type: 'FILL_FIELD',
              formId: s.form.id,
              fieldKey: pending.field.key,
              value,
            })
            if (!alive(runId)) return
            if (res.ok) {
              s.filled.add(pending.field.key)
              setProgress({ done: s.filled.size + s.skipped.size, total: s.fields.length })
              go('FILL_OK')
            } else {
              const msg = `Sorry, I couldn't fill ${pending.field.label}: ${res.error ?? 'unknown error'}. Please try again.`
              push('assistant', msg)
              await speak(msg)
              if (!alive(runId)) return
              go('FILL_FAIL')
            }
          } catch (e) {
            if (!alive(runId)) return
            push('system', `Fill failed: ${String(e)}`)
            go('FILL_FAIL')
          }
          return
        }

        case 'CONFIRMING_FIELD': {
          const s = sessionRef.current
          const pending = lastPendingRef.current
          const confirmMsg = pending
            ? `Done — ${pending.field.label} is set to "${pending.text}".`
            : 'Done.'
          push('assistant', confirmMsg)
          await speak(confirmMsg)
          if (!alive(runId)) return
          // Advance past the just-filled field before announcing the next.
          if (s && pending) {
            const idx = s.fields.findIndex((f) => f.key === pending.field.key)
            if (idx >= s.index) s.index = idx + 1
          }
          const hasMore = nextField() !== null
          go(hasMore ? 'CONFIRM_OK' : 'ALL_FIELDS_DONE')
          return
        }

        case 'REVIEWING_FORM': {
          const s = sessionRef.current
          let values: FieldValue[] = []
          try {
            values = await send<FieldValue[]>({ type: 'GET_VALUES' })
          } catch {
            /* read-back is best-effort */
          }
          if (!alive(runId)) return
          const answered = values.filter((v) => v.value.trim() !== '')
          const summary =
            answered.length > 0
              ? `Here's what I have: ${answered.map((v) => `${v.label}: ${v.value}`).join('. ')}.`
              : 'I did not capture any answers.'
          push('assistant', summary)
          await speak(summary.length > 300 ? 'Here is a summary of your answers.' : summary)
          if (!alive(runId)) return
          go('REVIEW_DONE')
          return
        }

        case 'AWAITING_SUBMISSION_CONFIRMATION': {
          const msg =
            'Please review your answers. Say "yes" or "submit" to send the form, or "no" to go back and change something.'
          push('assistant', msg)
          await speak(msg)
          if (!alive(runId)) return
          sttRef.current?.start()
          return
        }

        case 'SUBMITTING': {
          const s = sessionRef.current
          try {
            const res = await send<{ ok: boolean; error?: string }>({
              type: 'SUBMIT_FORM',
              formId: s?.form.id ?? '',
            })
            if (!alive(runId)) return
            if (res.ok) go('SUBMIT_OK')
            else {
              push('system', `Submit failed: ${res.error ?? 'unknown'}`)
              go('SUBMIT_FAIL')
            }
          } catch (e) {
            if (!alive(runId)) return
            push('system', `Submit failed: ${String(e)}`)
            go('SUBMIT_FAIL')
          }
          return
        }

        case 'COMPLETED': {
          const msg = 'The form was submitted. Thank you! You can close this panel or start a new session.'
          push('assistant', msg)
          await speak(msg)
          return
        }

        case 'CANCELLED': {
          push('system', 'Session cancelled. Values already filled remain in the form; nothing was submitted.')
          return
        }

        case 'ERROR': {
          const msg = 'Something went wrong. You can press Start to try again.'
          push('assistant', msg)
          await speak(msg)
          return
        }

        default:
          return
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alive, announceText, go, nextField, push, send, speak],
  )

  const runCommand = useCallback(
    async (command: NonNullable<Interpretation['command']>, field: SerializableField | null) => {
      const machine = machineRef.current
      const s = sessionRef.current
      // Enter HANDLING_COMMAND (valid from LISTENING), then resolve.
      if (!machine.can('USER_INTERRUPT')) return
      machine.dispatch('USER_INTERRUPT')
      machineStateRef.current = machine.state
      setMachineState(machine.state)

      const finish = (event: Event) => {
        const r = machine.dispatch(event)
        if (r.ok) {
          machineStateRef.current = r.to
          setMachineState(r.to)
          void enter(r.to)
        }
      }

      switch (command) {
        case 'cancel':
          finish('CANCEL')
          return
        case 'repeat':
          finish('REANNOUNCE')
          return
        case 'list_options': {
          const opts = field?.options.length
            ? `Options for ${field.label}: ${field.options.map((o) => o.label).join(', ')}.`
            : 'There are no options for this field.'
          push('assistant', opts)
          await speak(opts)
          finish('COMMAND_DONE')
          return
        }
        case 'explain': {
          const msg = field
            ? `${field.label}${field.required ? ' (required)' : ''}.${field.description ? ' ' + field.description : ''}`
            : 'I cannot explain this field.'
          push('assistant', msg)
          await speak(msg)
          finish('COMMAND_DONE')
          return
        }
        case 'go_back': {
          if (s) {
            // Step back to the most recent answered field and re-ask it.
            let i = s.index - 1
            while (i >= 0 && !s.filled.has(s.fields[i].key)) i--
            if (i >= 0) {
              const key = s.fields[i].key
              s.filled.delete(key)
              s.index = i
            } else {
              push('system', 'There is no previous answer to change.')
            }
          }
          finish('REANNOUNCE')
          return
        }
        case 'skip':
        case 'next': {
          if (!s || !field) {
            finish('COMMAND_DONE')
            return
          }
          if (field.required) {
            const msg = `Sorry, ${field.label} is required — I can't skip it.`
            push('assistant', msg)
            await speak(msg)
          } else {
            s.skipped.add(field.key)
            s.index++
            setProgress({ done: s.filled.size + s.skipped.size, total: s.fields.length })
          }
          finish('REANNOUNCE')
          return
        }
      }
    },
    [enter, push, send, speak],
  )

  const handleTranscript = useCallback(
    async (text: string) => {
      push('user', text)
      const state = machineStateRef.current

      if (state === 'AWAITING_SUBMISSION_CONFIRMATION') {
        const verdict = interpretConfirmationStub(text)
        if (verdict === 'confirm') go('SUBMIT_CONFIRMED')
        else if (verdict === 'reject') go('SUBMIT_REJECTED')
        else {
          const msg = 'I did not catch that. Say "yes" to submit or "no" to go back.'
          push('assistant', msg)
          await speak(msg)
          sttRef.current?.start()
        }
        return
      }

      if (state !== 'LISTENING') return

      const field = nextField()
      if (!field) return
      const interp = interpretStub(text, field)

      if (interp.intent === 'command' && interp.command) {
        // Commands enter HANDLING_COMMAND from LISTENING (runCommand dispatches
        // USER_INTERRUPT itself), then resolve via REANNOUNCE/COMMAND_DONE.
        await runCommand(interp.command, field)
        return
      }

      pendingAnswerRef.current = { field, text: interp.value ?? text }
      lastPendingRef.current = pendingAnswerRef.current
      go('USER_RESPONSE')
    },
    [go, nextField, push, runCommand, speak],
  )

  const start = useCallback(() => {
    runIdRef.current++
    const runId = runIdRef.current
    setChat([])
    sessionRef.current = null
    pendingAnswerRef.current = null
    lastPendingRef.current = null
    const machine = machineRef.current
    // Walk back to IDLE (RESTART where valid, CANCEL otherwise), then START.
    for (let i = 0; i < 4 && machine.state !== 'IDLE'; i++) {
      if (!machine.dispatch('RESTART').ok) machine.dispatch('CANCEL')
    }
    machineStateRef.current = machine.state
    setMachineState(machine.state)
    go('START')
  }, [go])

  const cancel = useCallback(() => {
    runIdRef.current++
    sttRef.current?.abort()
    ttsRef.current?.stop()
    const r = machineRef.current.dispatch('CANCEL')
    machineStateRef.current = machineRef.current.state
    setMachineState(machineRef.current.state)
    if (r.ok) void enter(machineRef.current.state)
    push('system', 'Session cancelled.')
  }, [enter, push])

  const pause = useCallback(() => {
    ttsRef.current?.pause()
    setTtsPaused(true)
  }, [])

  const resume = useCallback(() => {
    ttsRef.current?.resume()
    setTtsPaused(false)
  }, [])

  const stopSpeaking = useCallback(() => {
    ttsRef.current?.stop()
    setTtsSpeaking(false)
    setTtsPaused(false)
  }, [])

  const changeRate = useCallback((r: number) => {
    setRate(r)
    ttsRef.current?.setRate(r)
  }, [])

  /** Mic button: barge-in while the assistant announces a question; otherwise toggle listening. */
  const toggleListen = useCallback(() => {
    const stt = sttRef.current
    if (!stt) return
    const st = machineStateRef.current
    if (st === 'ANNOUNCING_FIELD' && ttsRef.current?.isSpeaking) {
      ttsRef.current.stop()
      setTtsSpeaking(false)
      setTtsPaused(false)
      go('USER_INTERRUPT') // -> LISTENING
      return
    }
    if (sttState === 'listening') stt.stop()
    else if (st === 'LISTENING' || st === 'AWAITING_SUBMISSION_CONFIRMATION') stt.start()
  }, [go, sttState])

  useEffect(() => {
    const stt = new SpeechInput({
      onStateChange: (state, detail) => {
        setSttState(state)
        setInterim('')
        if (state === 'permission-denied') {
          setMicDenied(true)
          const msg =
            'Microphone access was denied. Please allow microphone access for this extension and try again.'
          push('assistant', msg)
          void ttsRef.current?.speak(msg)
        } else if (state === 'error' && detail) {
          push('system', detail)
        }
      },
      onTranscript: (text) => void handleTranscript(text),
      onInterim: (text) => setInterim(text),
    })
    const tts = new SpeechOutput({
      onStateChange: (s) => {
        setTtsSpeaking(s === 'speaking')
        if (s === 'idle') setTtsPaused(false)
      },
    })
    sttRef.current = stt
    ttsRef.current = tts
    // Debug/testing hook: lets automated tests inject transcripts without a mic.
    ;(window as unknown as { __vffa?: unknown }).__vffa = {
      submitTranscript: (text: string) => void handleTranscript(text),
      getState: () => machineStateRef.current,
    }
    return () => {
      stt.dispose()
      tts.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const currentField = sessionRef.current ? nextField() : null

  return {
    phase,
    machineState,
    chat,
    sttState,
    interim,
    ttsSpeaking,
    ttsPaused,
    rate,
    progress,
    micDenied,
    currentField,
    start,
    cancel,
    pause,
    resume,
    stopSpeaking,
    changeRate,
    toggleListen,
  }
}
