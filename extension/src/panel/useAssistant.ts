import { useCallback, useEffect, useRef, useState } from 'react'
import type { SerializableField, SerializableForm } from '../shared/browser/forms'
import type { FillResult, FillValue } from '../shared/browser/fill'
import { SpeechInput, type SttState } from '../shared/speech/stt'
import { SpeechOutput } from '../shared/speech/tts'

export type AssistantPhase =
  | 'idle'
  | 'detecting'
  | 'announcing'
  | 'listening'
  | 'working'
  | 'completed'
  | 'cancelled'
  | 'error'

export interface ChatEntry {
  id: number
  role: 'assistant' | 'user' | 'system'
  text: string
}

interface Session {
  form: SerializableForm
  fields: SerializableField[]
  filled: Set<string>
  index: number
}

let entryId = 0

export function useAssistant() {
  const [phase, setPhase] = useState<AssistantPhase>('idle')
  const [chat, setChat] = useState<ChatEntry[]>([])
  const [sttState, setSttState] = useState<SttState>('idle')
  const [ttsSpeaking, setTtsSpeaking] = useState(false)
  const [ttsPaused, setTtsPaused] = useState(false)
  const [rate, setRate] = useState(1)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [micDenied, setMicDenied] = useState(false)

  const sessionRef = useRef<Session | null>(null)
  const sttRef = useRef<SpeechInput | null>(null)
  const ttsRef = useRef<SpeechOutput | null>(null)
  const cancelledRef = useRef(false)
  const phaseRef = useRef<AssistantPhase>('idle')

  const push = useCallback((role: ChatEntry['role'], text: string) => {
    setChat((c) => [...c, { id: ++entryId, role, text }])
  }, [])

  const setPhaseBoth = useCallback((p: AssistantPhase) => {
    phaseRef.current = p
    setPhase(p)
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

  const nextField = useCallback((): SerializableField | null => {
    const s = sessionRef.current
    if (!s) return null
    while (s.index < s.fields.length) {
      const f = s.fields[s.index]
      if (!s.filled.has(f.key)) return f
      s.index++
    }
    return null
  }, [])

  const announce = useCallback(async () => {
    const s = sessionRef.current
    const field = nextField()
    if (!s || !field) {
      setPhaseBoth('completed')
      const msg = 'All done. Please review the form, then tell me when you are ready to submit.'
      push('assistant', msg)
      await speak(msg)
      return
    }
    const req = field.required ? ' (required)' : ''
    const opts =
      field.options.length > 1
        ? ` Options: ${field.options.map((o) => o.label).join(', ')}.`
        : ''
    const msg = `Next question: ${field.label}${req}.${opts} Your answer?`
    push('assistant', msg)
    setPhaseBoth('announcing')
    await speak(msg)
    if (cancelledRef.current) return
    setPhaseBoth('listening')
    sttRef.current?.start()
  }, [nextField, push, setPhaseBoth, speak])

  const handleTranscript = useCallback(
    async (text: string) => {
      const s = sessionRef.current
      if (!s || phaseRef.current !== 'listening') return
      push('user', text)
      const field = nextField()
      if (!field) return

      // Interim bridge until Phase 4: send the raw transcript; fillField does
      // deterministic option matching and read-back verification.
      setPhaseBoth('working')
      const value: FillValue =
        field.kind === 'checkbox' ? [text] : text
      try {
        const res = await send<FillResult>({
          type: 'FILL_FIELD',
          formId: s.form.id,
          fieldKey: field.key,
          value,
        })
        if (res.ok) {
          s.filled.add(field.key)
          setProgress({ done: s.filled.size, total: s.fields.length })
          const confirm = `Got it — ${field.label}: ${res.actual ?? text}.`
          push('assistant', confirm)
          await speak(confirm)
        } else {
          const err = `Sorry, I couldn't use "${text}" for ${field.label}: ${res.error ?? 'unknown error'}. Please try again.`
          push('assistant', err)
          await speak(err)
          if (cancelledRef.current) return
          setPhaseBoth('listening')
          sttRef.current?.start()
          return
        }
      } catch (e) {
        const err = `Something went wrong filling ${field.label}: ${String(e)}`
        push('system', err)
        setPhaseBoth('error')
        return
      }
      if (cancelledRef.current) return
      s.index++
      await announce()
    },
    [announce, nextField, push, send, setPhaseBoth, speak],
  )

  const start = useCallback(async () => {
    cancelledRef.current = false
    setChat([])
    setPhaseBoth('detecting')
    push('system', 'Looking for a form on this page…')
    try {
      const forms = await send<SerializableForm[] | { error: string }>({ type: 'GET_FORMS' })
      if (!Array.isArray(forms)) throw new Error(forms.error)
      const form = forms[0]
      if (!form || form.fields.length === 0) {
        const msg = 'No supported form found on this page.'
        push('assistant', msg)
        await speak(msg)
        setPhaseBoth('idle')
        return
      }
      sessionRef.current = { form, fields: form.fields, filled: new Set(), index: 0 }
      setProgress({ done: 0, total: form.fields.length })
      push('system', `Found form "${form.id}" with ${form.fields.length} fields.`)
      const intro = `I found a form with ${form.fields.length} questions. I'll guide you through it one question at a time. You can say "skip" is not supported yet — just answer each question, or press Cancel to stop.`
      push('assistant', intro)
      await speak(intro)
      if (cancelledRef.current) return
      await announce()
    } catch (e) {
      const msg = `Could not reach the page: ${String(e)}`
      push('system', msg)
      setPhaseBoth('error')
    }
  }, [announce, push, send, setPhaseBoth, speak])

  const cancel = useCallback(() => {
    cancelledRef.current = true
    sttRef.current?.abort()
    ttsRef.current?.stop()
    sessionRef.current = null
    setPhaseBoth('cancelled')
    push('system', 'Session cancelled. Form data on the page was left as-is.')
  }, [push, setPhaseBoth])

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

  /** Mic button: if the assistant is speaking, treat as interruption — stop speech, then listen. */
  const toggleListen = useCallback(() => {
    const stt = sttRef.current
    if (!stt) return
    if (ttsRef.current?.isSpeaking || ttsPaused) {
      ttsRef.current?.stop()
      setTtsSpeaking(false)
      setTtsPaused(false)
    }
    if (sttState === 'listening') stt.stop()
    else stt.start()
  }, [sttState, ttsPaused])

  useEffect(() => {
    const stt = new SpeechInput({
      onStateChange: (state, detail) => {
        setSttState(state)
        if (state === 'permission-denied') {
          setMicDenied(true)
          const msg =
            'Microphone access was denied. Please allow microphone access for this extension and try again. You can also use the text fallback.'
          push('assistant', msg)
          // TTS may not be reachable without audio permission path issues; still try.
          void ttsRef.current?.speak(msg)
        } else if (state === 'error' && detail) {
          push('system', detail)
        }
      },
      onTranscript: (text) => void handleTranscript(text),
      onInterim: () => {},
    })
    const tts = new SpeechOutput({
      onStateChange: (s) => {
        setTtsSpeaking(s === 'speaking')
        if (s === 'idle') setTtsPaused(false)
      },
    })
    sttRef.current = stt
    ttsRef.current = tts
    return () => {
      stt.dispose()
      tts.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const currentField = sessionRef.current ? nextField() : null

  return {
    phase,
    chat,
    sttState,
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
