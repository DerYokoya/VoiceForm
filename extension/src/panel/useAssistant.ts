import { ListeningCue } from '../shared/speech/listeningCue'
import { microphoneGuidance } from '../shared/speech/microphoneGuidance'
import { applySpelling } from './spelling'
import { matchVoiceControl, type VoiceControl } from './voiceControls'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SerializableField, SerializableForm } from '../shared/browser/forms'
import type { FillResult, FillValue } from '../shared/browser/fill'
import { SpeechInput, type SttState } from '../shared/speech/stt'
import { SpeechOutput } from '../shared/speech/tts'
import { ConversationMachine, type Event, type State } from '../shared/conversation/machine'
import { SessionManager } from '../shared/conversation/session'
import { checkAnswers, existingValidKeys, normalizeFreeText, validateAnswer, type ReadBackValue } from '../shared/conversation/validate'
import { interpretUtterance } from '../shared/ai/interpret'
import { interpretYesNo } from '../shared/ai/commands'
import type { Interpretation, InterpretationSource } from '../shared/ai/types'
import { isLlmConfigured } from '../shared/ai/llm'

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

interface PendingAnswer {
  field: SerializableField
  /** Raw transcript; replaced by the normalized value once interpreted. */
  text: string
  /** Normalized option values for multi-value (checkbox) answers. */
  values?: string[]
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
  const [interpretationMode, setInterpretationMode] = useState<InterpretationSource | 'ready'>(
    () => isLlmConfigured() ? 'ready' : 'local',
  )
  const submissionConfirmedRef = useRef(false)
  const cueRef = useRef(new ListeningCue())
  const cuePendingRef = useRef(false)
  const [micDenied, setMicDenied] = useState(false)
  const [interim, setInterim] = useState('')
  const [paused, setPaused] = useState(false)

  const sessionRef = useRef(new SessionManager())
  const pendingAnswerRef = useRef<PendingAnswer | null>(null)
  const lastPendingRef = useRef<PendingAnswer | null>(null)
  const sttRef = useRef<SpeechInput | null>(null)
  const ttsRef = useRef<SpeechOutput | null>(null)
  const runIdRef = useRef(0)
  /** Second recogniser that waits for button names while the answer mic is closed. */
  const controlSttRef = useRef<SpeechInput | null>(null)
  const answerMicBusyRef = useRef(false)
  const safariControlsEnabledRef = useRef(false)
  const voiceControlRef = useRef<(command: VoiceControl) => void>(() => {})
  const machineStateRef = useRef<State>('IDLE')

  const phase = phaseFor(machineState)

  const push = useCallback((role: ChatEntry['role'], text: string) => {
    setChat((c) => [...c, { id: ++entryId, role, text }])
  }, [])

  /** Speak calls that arrived while paused, waiting to be released by resume (true) or cancel/clear (false). */
  const pauseWaitersRef = useRef<((proceed: boolean) => void)[]>([])

  const releasePauseWaiters = useCallback((proceed: boolean) => {
    const waiters = pauseWaitersRef.current
    pauseWaitersRef.current = []
    for (const release of waiters) release(proceed)
  }, [])

  const speak = useCallback(async (text: string) => {
    // Never start speaking during a pause; wait for resume, or give up if the session ended.
    if (sessionRef.current.isPaused) {
      const proceed = await new Promise<boolean>((resolve) => pauseWaitersRef.current.push(resolve))
      if (!proceed) return
    }
    await ttsRef.current?.speak(text)
  }, [])

  const send = useCallback(
    <T,>(message: object): Promise<T> =>
      new Promise((resolve, reject) => {
        const sendToTab = (tabId: number | undefined) => {
          if (tabId == null) return reject(new Error('No form tab'))
          const attempt = (remaining: number) => {
            chrome.tabs.sendMessage(tabId, message, (response) => {
              const error = chrome.runtime.lastError
              if (error) {
                // The side panel can open before the page's content script is ready.
                // Retry read-only discovery once to absorb that startup race.
                if (remaining > 0 && (message as { type?: string }).type === 'GET_FORMS') {
                  setTimeout(() => attempt(remaining - 1), 200)
                  return
                }
                reject(new Error(error.message))
                return
              }
              resolve(response as T)
            })
          }
          attempt(1)
        }
        const target = new URLSearchParams(window.location.search).get('targetTabId')
        if (target !== null && /^\d+$/.test(target)) sendToTab(Number(target))
        else chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => sendToTab(tab?.id))
      }),
    [],
  )

  const alive = useCallback((runId: number) => runId === runIdRef.current, [])

  /** Dispatch an event, update UI state, and run the entry side-effects for the new state. */
  const go = useCallback(
    (event: Event) => {
      // While paused, hold events (e.g. a fill result arriving late) until resume.
      if (sessionRef.current.isPaused) {
        sessionRef.current.defer(event)
        return
      }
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

  const nextField = useCallback((): SerializableField | null => sessionRef.current.nextField(), [])

  const announceText = useCallback((field: SerializableField) => {
    const req = field.required ? ' (required)' : ''
    const opts = field.options.length > 0 ? ' Say "what are my options" to hear the choices.' : ''
    return `Next question: ${field.label}${req}.${opts} Your answer?`
  }, [])

  /** Human-readable answer for confirmations: option labels, not raw values. */
  const describeAnswer = useCallback((field: SerializableField, pending: PendingAnswer): string => {
    if (field.options.length > 0) {
      const labelFor = (v: string) => field.options.find((o) => o.value === v)?.label ?? v
      if (pending.values?.length) return pending.values.map(labelFor).join(', ')
      return labelFor(pending.text)
    }
    // Strip trailing punctuation from free-text answers for display
    return pending.text.replace(/[.,!?;:"'()<>[\]{}]+$/, '').trim()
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
            // The largest form, so a header search box is not mistaken for the real one.
            const form = [...forms].sort((a, b) => b.fields.length - a.fields.length)[0]
            if (!form || form.fields.length === 0) {
              push('assistant', 'No supported form found on this page.')
              go('NO_FORM')
              return
            }
            const values = await send<ReadBackValue[]>({ type: 'GET_VALUES', formId: form.id })
            if (!alive(runId)) return
            if (!Array.isArray(values)) throw new Error('Could not read existing form values')
            const existing = existingValidKeys(form.fields, values)
            sessionRef.current.start(form, existing)
            setProgress(sessionRef.current.progress)
            push('system', `Found form "${form.id}" with ${form.fields.length} fields.`)
            if (existing.length) push('system', `Kept ${existing.length} already filled field${existing.length === 1 ? '' : 's'}.`)
            go('FORM_FOUND')
          } catch (e) {
            if (!alive(runId)) return
            push('system', `Could not reach the page: ${String(e)}`)
            go('SPEECH_ERROR')
          }
          return
        }

        case 'ANALYZING_FORM': {
          go(nextField() ? 'ANALYSIS_DONE' : 'ALL_FIELDS_DONE')
          return
        }

        case 'ANNOUNCING_FIELD': {
          // Fill any answers the user already gave for upcoming fields
          // (multi-field utterances like "Montreal, Quebec, Canada").
          const session = sessionRef.current
          for (;;) {
            const upcoming = nextField()
            if (!upcoming || !session.isActive) break
            const extra = session.takeExtra(upcoming.key)
            if (extra === undefined) break
            const check = validateAnswer(upcoming, extra)
            if (!check.ok) {
              push('system', `Ignored an unreadable early answer for ${upcoming.label}.`)
              continue
            }
            const extraValue: FillValue =
              upcoming.kind === 'checkbox' ? extra.split(',') : extra
            try {
              const res = await send<FillResult>({
                type: 'FILL_FIELD',
                formId: session.formId,
                fieldKey: upcoming.key,
                value: extraValue,
              })
              if (!alive(runId)) return
              if (res.ok) {
                session.markFilled(upcoming.key)
                session.advancePast(upcoming.key)
                setProgress(session.progress)
                push('system', `Also filled ${upcoming.label}: ${extra}.`)
              }
            } catch {
              /* best-effort: the field will be asked normally if fill fails */
            }
          }
          const field = nextField()
          if (!field) {
            go('ALL_FIELDS_DONE')
            return
          }
          const msg = announceText(field)
          push('assistant', msg)
          await speak(msg)
          if (!alive(runId)) return
          cuePendingRef.current = true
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
          const session = sessionRef.current
          const interp = await interpretUtterance(pending.text, pending.field, {
            fields: [...session.fields],
            onSource: (source) => { if (alive(runId)) setInterpretationMode(source) },
          })
          if (!alive(runId)) return

          if (interp.intent === 'command' && interp.command) {
            await runCommand(interp.command, pending.field, interp.commandTarget)
            return
          }

          const usable = (i: Interpretation) =>
            (i.intent === 'answer' || i.intent === 'correction') &&
            !i.needsClarification &&
            (i.value !== null || (i.values?.length ?? 0) > 0)

          // Correction ("actually I meant ..."): if it doesn't work for the
          // current field, try the most recently answered field instead —
          // that is usually what the user is fixing.
          if (interp.intent === 'correction' && !usable(interp)) {
            const prev = session.goBack()
            if (prev) {
              const reinterp = await interpretUtterance(pending.text, prev, {
                fields: [...session.fields],
                onSource: (source) => { if (alive(runId)) setInterpretationMode(source) },
              })
              if (!alive(runId)) return
              if (usable(reinterp)) {
                pending.field = prev
                pending.text = reinterp.value ?? pending.text
                if (reinterp.values) {
                  pending.values = reinterp.values
                  pending.text = reinterp.values.join(', ')
                }
                for (const extra of reinterp.additionalFields ?? []) {
                  session.captureExtra(extra.key, extra.value)
                }
                go('INTERPRETATION_DONE')
                return
              }
              const msg =
                reinterp.clarification ??
                `Sorry, I did not understand that for ${prev.label}. ${announceText(prev)}`
              push('assistant', msg)
              await speak(msg)
              if (!alive(runId)) return
              go('CLARIFY_NEEDED')
              return
            }
            // No earlier answer to correct: fall through and treat it as an
            // answer (or clarification) for the current field.
          }

          if (
            interp.needsClarification ||
            (interp.intent !== 'answer' && interp.intent !== 'correction') ||
            (interp.value === null && !interp.values?.length)
          ) {
            const msg =
              interp.clarification ??
              interp.explanation ??
              `Sorry, I did not understand that. ${announceText(pending.field)}`
            push('assistant', msg)
            await speak(msg)
            if (!alive(runId)) return
            go('CLARIFY_NEEDED')
            return
          }

          // Answer or correction: keep the normalized value for validation/fill.
          pending.text = interp.value ?? pending.text
          if (interp.values) {
            pending.values = interp.values
            pending.text = interp.values.join(', ')
          }
          // Answers volunteered for later fields are stored, then auto-filled
          // when the conversation reaches them.
          for (const extra of interp.additionalFields ?? []) {
            session.captureExtra(extra.key, extra.value)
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
          if (pending.field.kind === 'text' || pending.field.kind === 'textarea') {
            pending.text = normalizeFreeText(pending.text)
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
          if (!s.isActive || !pending) {
            go('SPEECH_ERROR')
            return
          }
          const value: FillValue =
            pending.field.kind === 'checkbox'
              ? (pending.values ?? pending.text.split(','))
              : pending.text
          try {
            const res = await send<FillResult>({
              type: 'FILL_FIELD',
              formId: s.formId,
              fieldKey: pending.field.key,
              value,
            })
            if (!alive(runId)) return
            if (res.ok) {
              s.markFilled(pending.field.key)
              setProgress(s.progress)
              // Dependent fields: the page may have changed option lists
              // (e.g. province options after choosing a country). Re-detect
              // and refresh the session's field metadata.
              try {
                const forms = await send<SerializableForm[] | { error: string }>({ type: 'GET_FORMS' })
                if (!alive(runId)) return
                if (Array.isArray(forms)) {
                  const updated = forms.find((f) => f.id === s.formId)
                  if (updated) s.refreshFields(updated.fields)
                }
              } catch {
                /* metadata refresh is best-effort */
              }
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
          const display = pending ? describeAnswer(pending.field, pending) : null
          const confirmMsg = pending
            ? `Done — I've set ${pending.field.label} to "${display}".`
            : 'Done.'
          push('assistant', confirmMsg)
          await speak(confirmMsg)
          if (!alive(runId)) return
          // Advance past the just-filled field before announcing the next.
          if (pending) s.advancePast(pending.field.key)
          const hasMore = nextField() !== null
          go(hasMore ? 'CONFIRM_OK' : 'ALL_FIELDS_DONE')
          return
        }

        case 'REVIEWING_FORM': {
          const s = sessionRef.current
          let values: ReadBackValue[] = []
          try {
            values = await send<ReadBackValue[]>({ type: 'GET_VALUES' })
          } catch {
            /* read-back is best-effort */
          }
          if (!alive(runId)) return

          // Pre-submission check: required fields present, values still valid.
          // On any issue, jump back to the first bad field and re-ask it.
          const issues = s.isActive ? checkAnswers(s.fields, values) : []
          if (issues.length > 0 && s.isActive) {
            const first = issues[0]
            const target = s.rewindTo(first.key)
            const more =
              issues.length > 1
                ? ` There ${issues.length - 1 === 1 ? 'is' : 'are'} ${issues.length - 1} more problem${issues.length - 1 === 1 ? '' : 's'}.`
                : ''
            const msg = `Before we submit, I found a problem: ${first.label} ${first.reason}.${more} Let's fix it.`
            push('assistant', msg)
            await speak(msg)
            if (!alive(runId)) return
            if (target) {
              go('USER_INTERRUPT') // -> HANDLING_COMMAND
              go('REANNOUNCE') // -> ANNOUNCING_FIELD, re-asks the bad field
              return
            }
          }

          const byKey = new Map(s.fields.map((f) => [f.key, f]))
          const answered = values.flatMap((v) => {
            const f = byKey.get(v.key)
            if (!f || !v.value.trim()) return []
            const text = f.options.find((o) => o.value === v.value)?.label ?? v.value
            return [{ label: f.label, value: text }]
          })
          const summary =
            answered.length > 0
              ? `Here's what I have: ${answered.map((v) => `${v.label}: ${v.value}`).join('. ')}.`
              : 'I did not capture any answers.'
          push('assistant', summary)
          await speak(summary)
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
          cuePendingRef.current = true
          sttRef.current?.start()
          return
        }

        case 'SUBMITTING': {
          const s = sessionRef.current
          try {
            const res = await send<{ ok: boolean; confirmed?: boolean; error?: string }>({
              type: 'SUBMIT_FORM',
              formId: s.formId,
            })
            if (!alive(runId)) return
            if (res.ok) {
              submissionConfirmedRef.current = res.confirmed === true
              go('SUBMIT_OK')
            }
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
          // Privacy: nothing about the answers is kept once the form is submitted.
          sessionRef.current.complete()
          pendingAnswerRef.current = null
          lastPendingRef.current = null
          setProgress({ done: 0, total: 0 })
          const msg = submissionConfirmedRef.current
            ? 'The form was submitted. Thank you! You can close this panel or start a new session.'
            : 'Submission was requested. Please check the page for confirmation.'
          push('assistant', msg)
          await speak(msg)
          return
        }

        case 'CANCELLED': {
          // Session data was already discarded by cancel(); say so audibly as well as in the log.
          const msg = 'Session cancelled. Values already filled remain in the form; nothing was submitted.'
          push('system', msg)
          await speak(msg)
          return
        }

        case 'ERROR': {
          sessionRef.current.clear()
          pendingAnswerRef.current = null
          lastPendingRef.current = null
          setProgress({ done: 0, total: 0 })
          const msg = 'Something went wrong. You can press Start or refresh the page to try again.'
          push('assistant', msg)
          await speak(msg)
          return
        }

        default:
          return
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alive, announceText, describeAnswer, go, nextField, push, send, speak],
  )

  /** Stop all speech I/O and invalidate any in-flight async work from the current run. */
  const haltActivity = useCallback(() => {
    cuePendingRef.current = false
    runIdRef.current++
    releasePauseWaiters(false)
    sttRef.current?.abort()
    answerMicBusyRef.current = false
    ttsRef.current?.stop()
    setTtsSpeaking(false)
    setTtsPaused(false)
    setInterim('')
  }, [releasePauseWaiters])

  /** Forget the answers held in memory for the current run. */
  const dropPendingAnswers = useCallback(() => {
    pendingAnswerRef.current = null
    lastPendingRef.current = null
  }, [])

  /**
   * Cancel: takes effect immediately, even while paused. Stops speech, discards
   * session data and queued events, then moves the machine to CANCELLED.
   * Values already written into the page stay there; nothing is submitted.
   */
  const cancel = useCallback(() => {
    if (!machineRef.current.can('CANCEL')) return
    haltActivity()
    sessionRef.current.cancel() // drops data and queued events; also lifts the pause
    dropPendingAnswers()
    setPaused(false)
    setProgress({ done: 0, total: 0 })
    go('CANCEL')
  }, [dropPendingAnswers, go, haltActivity])

  /**
   * Clear session information (spec §4.7): end whatever is running, wipe the
   * session, the pending answers and the conversation log, and return to IDLE.
   */
  const clearSession = useCallback(() => {
    setInterpretationMode(isLlmConfigured() ? 'ready' : 'local')
    haltActivity()
    sessionRef.current.clear()
    dropPendingAnswers()
    machineRef.current.reset()
    machineStateRef.current = 'IDLE'
    setMachineState('IDLE')
    setPaused(false)
    setChat([])
    setProgress({ done: 0, total: 0 })
  }, [dropPendingAnswers, haltActivity])

  const runCommand = useCallback(
    async (command: NonNullable<Interpretation['command']>, field: SerializableField | null, commandTarget?: string) => {
      const runId = runIdRef.current
      const session = sessionRef.current
      // Enter HANDLING_COMMAND (valid from LISTENING and INTERPRETING_RESPONSE), then resolve.
      if (!machineRef.current.can('USER_INTERRUPT')) return
      go('USER_INTERRUPT')

      switch (command) {
        case 'cancel':
          cancel()
          return
        case 'repeat':
          go('REANNOUNCE')
          return
        case 'list_options': {
          const opts = field?.options.length
            ? `Options for ${field.label}: ${field.options.map((o) => o.label).join(', ')}.`
            : 'There are no options for this field.'
          push('assistant', opts)
          await speak(opts)
          if (!alive(runId)) return
          go('COMMAND_DONE')
          return
        }
        case 'explain': {
          const msg = field
            ? `${field.label}${field.required ? ' (required)' : ''}.${field.description ? ' ' + field.description : ''}`
            : 'I cannot explain this field.'
          push('assistant', msg)
          await speak(msg)
          if (!alive(runId)) return
          go('COMMAND_DONE')
          return
        }
        case 'go_back': {
          if (session.isActive) {
            // Step back to the most recent answered field and re-ask it.
            if (session.goBack()) setProgress(session.progress)
            else push('system', 'There is no previous answer to change.')
          }
          go('REANNOUNCE')
          return
        }
        case 'goto': {
          const dest = commandTarget ? session.fields.find((f) => f.key === commandTarget) : null
          if (session.isActive && dest && session.rewindTo(dest.key)) {
            setProgress(session.progress)
            go('REANNOUNCE')
          } else {
            push('system', 'I could not find that field.')
            go('COMMAND_DONE')
          }
          return
        }
        case 'skip':
        case 'next': {
          if (!session.isActive || !field) {
            go('COMMAND_DONE')
            return
          }
          if (field.required) {
            const msg = `Sorry, ${field.label} is required — I can't skip it.`
            push('assistant', msg)
            await speak(msg)
            if (!alive(runId)) return
          } else {
            session.skip(field.key)
            setProgress(session.progress)
          }
          go('REANNOUNCE')
          return
        }
      }
    },
    [alive, cancel, go, push, speak],
  )

  const handleTranscript = useCallback(
    async (text: string) => {
      // Paused: the mic is off, but drop anything that was already in flight.
      if (sessionRef.current.isPaused) return
      const control = matchVoiceControl(text)
      if (control) {
        voiceControlRef.current(control)
        return
      }
      text = applySpelling(text)
      push('user', text)
      const state = machineStateRef.current

      if (state === 'AWAITING_SUBMISSION_CONFIRMATION') {
        const verdict = interpretYesNo(text)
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
      // Interpretation (commands, normalization, clarification) happens in
      // INTERPRETING_RESPONSE so the LLM path can be async.
      pendingAnswerRef.current = { field, text }
      lastPendingRef.current = pendingAnswerRef.current
      go('USER_RESPONSE')
    },
    [go, nextField, push, runCommand, speak],
  )

  /** Start a new session. Anything left over from a previous run is discarded first. */
  const start = useCallback(() => {
    cueRef.current.prime()
    safariControlsEnabledRef.current = true
    sttRef.current?.primeMicrophone?.()
    clearSession()
    go('START')
  }, [clearSession, go])

  /**
   * Pause the session: silence the mic and speech, and hold back state-machine
   * events until resume. Position, answers and the interrupted state are kept.
   */
  const pause = useCallback(() => {
    if (!sessionRef.current.pause()) return
    setPaused(true)
    sttRef.current?.abort() // discard any half-heard answer
    answerMicBusyRef.current = false
    setInterim('')
    ttsRef.current?.pause()
    setTtsPaused(ttsRef.current?.isSpeaking ?? false)
    push('system', 'Session paused.')
  }, [push])

  /** Resume the paused session exactly where it stopped. */
  const resume = useCallback(() => {
    const session = sessionRef.current
    if (!session.resume()) return
    setPaused(false)
    push('system', 'Session resumed.')
    const hadHeldSpeech = pauseWaitersRef.current.length > 0
    releasePauseWaiters(true) // lets any speech that was held back during the pause go ahead

    const tts = ttsRef.current
    const wasSpeaking = tts?.isSpeaking ?? false
    if (wasSpeaking) {
      tts?.resume() // the interrupted announcement carries on and advances the machine itself
      setTtsPaused(false)
    }

    const queued = session.takeDeferred()
    if (queued.length > 0) {
      for (const event of queued) go(event)
      return
    }
    if (wasSpeaking || hadHeldSpeech) return // that flow reopens the mic itself when it finishes

    // If mic permission was previously denied, reset it to allow retry
    if (micDenied) {
      setMicDenied(false)
    }

    // Nothing was speaking or queued: if we were waiting on the user, reopen the mic.
    const st = machineStateRef.current
    if (st === 'LISTENING' || st === 'AWAITING_SUBMISSION_CONFIRMATION') {
      sttRef.current?.start()
    }
  }, [go, push, releasePauseWaiters, micDenied])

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
    if (!stt || sessionRef.current.isPaused) return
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

  /**
   * Typed answer: takes the same path as a recognised phrase. This is how the
   * assistant is used in browsers without speech recognition (Firefox for Android,
   * Firefox before 160) and when the recognition service is blocked.
   */
  const submitText = useCallback(
    (text: string) => {
      const value = text.trim()
      if (!value || sessionRef.current.isPaused) return
      // Like the Mic button, typing interrupts a question that is still being read out.
      if (machineStateRef.current === 'ANNOUNCING_FIELD' && ttsRef.current?.isSpeaking) {
        ttsRef.current.stop()
        setTtsSpeaking(false)
        setTtsPaused(false)
        go('USER_INTERRUPT') // -> LISTENING
      }
      void handleTranscript(value)
    },
    [go, handleTranscript],
  )

  useEffect(() => {
    let controlsBlocked = false
    const controls = new SpeechInput({
      onStateChange: (state) => {
        if (state === 'permission-denied' || state === 'service-blocked') controlsBlocked = true
      },
      onTranscript: (text) => {
        const control = matchVoiceControl(text)
        if (control) voiceControlRef.current(control)
      },
    })
    const controlTimer = setInterval(() => {
      const separateWindow = new URLSearchParams(window.location.search).has('targetTabId')
      if ((!separateWindow || safariControlsEnabledRef.current) && !controlsBlocked && !answerMicBusyRef.current) controls.start()
    }, 500)
    controlSttRef.current = controls
    const stt = new SpeechInput({
      onBeforeStart: () => {
        answerMicBusyRef.current = true
        controlSttRef.current?.abort()
      },
      onStateChange: (state, detail) => {
        if (state === 'listening' && cuePendingRef.current) {
          cuePendingRef.current = false
          cueRef.current.play()
        } else if (state === 'permission-denied' || state === 'service-blocked' || state === 'error') {
          cuePendingRef.current = false
        }
        if (state !== 'listening' && state !== 'processing') answerMicBusyRef.current = false
        setSttState(state)
        setInterim('')
        if (state === 'permission-denied') {
          setMicDenied(true)
          const msg = microphoneGuidance(navigator.userAgent)
          push('assistant', msg)
          void ttsRef.current?.speak(msg)
        } else if (state === 'service-blocked' && detail) {
          // The browser's recognition service is off or unavailable; typed answers still work.
          push('assistant', detail)
          void ttsRef.current?.speak(detail)
        } else if (state === 'unsupported') {
          push('system', 'Speech recognition is not available in this browser. Type your answers instead.')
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
    const session = sessionRef.current
    return () => {
      // Panel closed: stop everything and keep nothing.
      runIdRef.current++
      pauseWaitersRef.current.forEach((release) => release(false))
      pauseWaitersRef.current = []
      clearInterval(controlTimer)
      cuePendingRef.current = false
      cueRef.current.dispose()
      controls.dispose()
      stt.dispose()
      tts.stop()
      session.clear()
      pendingAnswerRef.current = null
      lastPendingRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  voiceControlRef.current = (command) => {
    const state = machineStateRef.current
    const ended = ['IDLE', 'COMPLETED', 'CANCELLED', 'ERROR'].includes(state)
    if (command === 'start') {
      if (ended) start()
    } else if (command === 'stop_speech') stopSpeaking()
    else if (command === 'pause') pause()
    else if (command === 'resume') resume()
    else if (command === 'cancel') cancel()
    else if (command === 'mic_off') sttRef.current?.stop()
    else if (command === 'mic' && !sessionRef.current.isPaused) {
      if (state === 'ANNOUNCING_FIELD') toggleListen()
      else if (state === 'LISTENING' || state === 'AWAITING_SUBMISSION_CONFIRMATION') sttRef.current?.start()
    }
  }

  const session = sessionRef.current
  const currentField = session.isActive ? session.nextField() : null
  const canPause = session.isActive
  const hasSessionData = chat.length > 0 || session.hasData

  return {
    interpretationMode,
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
    paused,
    canPause,
    hasSessionData,
    start,
    cancel,
    pause,
    resume,
    clearSession,
    stopSpeaking,
    changeRate,
    toggleListen,
    submitText,
    speechSupported: sttState !== 'unsupported',
  }
}
