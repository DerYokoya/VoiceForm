import { useEffect, useRef, useState } from 'react'
import { useAssistant, type AssistantPhase } from './useAssistant'

const MODE_LABEL = {
  ready: 'LLM configured · awaiting response',
  llm: 'LLM active',
  local: 'Local mode',
  fallback: 'Local fallback',
} as const

const PHASE_LABEL: Record<AssistantPhase, string> = {
  idle: 'Ready',
  detecting: 'Looking for a form…',
  announcing: 'Assistant is speaking',
  listening: 'Listening…',
  working: 'Working…',
  reviewing: 'Reviewing your answers…',
  awaiting: 'Waiting for your confirmation',
  completed: 'Review and submit',
  cancelled: 'Cancelled',
  error: 'Error',
}

const STT_LABEL: Record<string, string> = {
  unsupported: 'Speech recognition not supported',
  idle: 'Microphone off',
  listening: 'Microphone on — speak now',
  processing: 'Processing speech…',
  'permission-denied': 'Microphone permission denied',
  'service-blocked': 'Speech recognition blocked',
  error: 'Speech recognition error',
}

/**
 * Typed answers, for browsers without speech recognition (Firefox for Android,
 * Firefox before 160) or when the recognition service is blocked.
 */
function TypedAnswer({ onSubmit, disabled }: { onSubmit: (text: string) => void; disabled: boolean }) {
  const [text, setText] = useState('')
  return (
    <form
      className="mb-2 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onSubmit(text)
        setText('')
      }}
    >
      <label htmlFor="typed-answer" className="sr-only">
        Type your answer
      </label>
      <input
        id="typed-answer"
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={disabled}
        autoComplete="off"
        enterKeyHint="send"
        placeholder="Type your answer…"
        className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-40"
      />
      <button
        type="submit"
        disabled={disabled || !text.trim()}
        className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-40"
      >
        Send
      </button>
    </form>
  )
}

export default function App() {
  const a = useAssistant()
  const conversationRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const conversation = conversationRef.current
    if (conversation) conversation.scrollTop = conversation.scrollHeight
  }, [a.chat.length])
  const busy = a.phase === 'detecting' || a.phase === 'announcing' || a.phase === 'working'
  const active = a.phase !== 'idle' && a.phase !== 'cancelled' && a.phase !== 'completed' && a.phase !== 'error'

  return (
    <main className="flex h-screen flex-col overflow-hidden bg-gray-50 text-gray-900">
      <header className="border-b border-gray-200 bg-white px-4 py-3">
        <h1 className="text-base font-semibold">Voice-First Form Assistant</h1>
        <span
          role="status"
          className={`my-1 inline-block rounded-full px-2 py-1 text-xs font-medium ${
            a.interpretationMode === 'llm' ? 'bg-green-100 text-green-800' :
            a.interpretationMode === 'fallback' ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-gray-700'
          }`}
        >
          {MODE_LABEL[a.interpretationMode]}
        </span>
        {new URLSearchParams(window.location.search).has('targetTabId') && (
          <p className="text-xs text-gray-600">Connected to the Safari tab where you opened this window. Keep that tab open.</p>
        )}
        <p className="text-xs text-gray-500">
          Your voice is transcribed by your browser and answers may be sent to an AI service to interpret them.
          Nothing is stored. Session data is erased when you finish or cancel.
        </p>
      </header>

      {/* Status: text + icon, never color alone */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-2 text-sm">
        <span aria-hidden="true">{a.paused ? '⏸' : a.sttState === 'listening' ? '🎙' : a.ttsSpeaking ? '🔊' : '○'}</span>
        <span role="status" aria-live="polite" className="font-medium">
          {a.paused
            ? 'Paused — press Resume to continue'
            : a.phase === 'listening' && !a.speechSupported
              ? 'Waiting for your typed answer'
              : PHASE_LABEL[a.phase]}
          {!a.paused && a.sttState === 'listening' ? ` — ${STT_LABEL[a.sttState]}` : ''}
        </span>
        {a.progress.total > 0 && (
          <span className="ml-auto text-xs text-gray-600">
            {a.progress.done}/{a.progress.total} fields
          </span>
        )}
      </div>

      {/* Progress bar with text equivalent */}
      {a.progress.total > 0 && (
        <div
          className="h-1.5 bg-gray-200"
          role="progressbar"
          aria-valuenow={a.progress.done}
          aria-valuemin={0}
          aria-valuemax={a.progress.total}
          aria-label="Form completion progress"
        >
          <div
            className="h-1.5 bg-blue-600 transition-all"
            style={{ width: `${(a.progress.done / a.progress.total) * 100}%` }}
          />
        </div>
      )}

      {/* Current field */}
      {a.currentField && active && (
        <section aria-label="Current field" className="border-b border-gray-200 bg-blue-50 px-4 py-2 text-sm">
          <span className="text-xs font-medium uppercase tracking-wide text-blue-700">Current question</span>
          <p className="font-medium">{a.currentField.label}</p>
          {a.currentField.options.length > 1 && (
            <p className="text-xs text-gray-600">
              Options: {a.currentField.options.map((o) => o.label).join(', ')}
            </p>
          )}
        </section>
      )}

      {/* Live interim transcript */}
      {a.interim && (
        <p className="border-b border-gray-200 bg-gray-100 px-4 py-1 text-xs italic text-gray-600">
          Hearing: {a.interim}
        </p>
      )}

      {/* Conversation log */}
      <div ref={conversationRef} role="log" aria-live="polite" aria-label="Conversation" className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {a.chat.length === 0 && (
          <p className="text-sm text-gray-500">
            Press Start, then allow microphone access. The assistant will read each question aloud and fill in your
            answers.
          </p>
        )}
        {a.chat.map((entry) => (
          <div
            key={entry.id}
            className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${
              entry.role === 'assistant'
                ? 'bg-white text-gray-900 shadow-sm'
                : entry.role === 'user'
                  ? 'ml-auto bg-blue-600 text-white'
                  : 'bg-yellow-50 text-gray-700'
            }`}
          >
            <span className="sr-only">
              {entry.role === 'assistant' ? 'Assistant: ' : entry.role === 'user' ? 'You said: ' : ''}
            </span>
            {entry.text}
          </div>
        ))}
      </div>

      {/* Controls */}
      <footer className="border-t border-gray-200 bg-white px-4 py-3">
        <TypedAnswer onSubmit={a.submitText} disabled={!active || a.paused} />
        {(a.micDenied || a.sttState === 'permission-denied') && (
          <div role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            <p>Microphone permission denied.</p>
            <p className="mt-1 text-xs text-red-600">Press Resume or Mic after enabling in settings, or type answers above.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {a.phase === 'idle' || a.phase === 'completed' || a.phase === 'cancelled' || a.phase === 'error' ? (
            <button
              onClick={() => void a.start()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {a.phase === 'completed' ? 'Start over' : 'Start assistant'}
            </button>
          ) : (
            <button
              onClick={a.cancel}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              Cancel
            </button>
          )}

          {a.speechSupported && (
            <button
              onClick={a.toggleListen}
              disabled={!active || busy || a.paused}
              aria-pressed={a.sttState === 'listening'}
              aria-label={a.sttState === 'listening' ? 'Stop listening' : 'Start listening'}
              className={`rounded-lg px-4 py-2 text-sm font-medium focus:outline-none focus:ring-2 ${
                a.sttState === 'listening'
                  ? 'bg-red-100 text-red-800 ring-red-400'
                  : 'bg-gray-200 text-gray-800 hover:bg-gray-300 ring-gray-400'
              } disabled:opacity-40`}
            >
              {a.sttState === 'listening' ? '⏹ Stop mic' : '🎙 Mic'}
            </button>
          )}

          <button
            onClick={a.paused ? a.resume : a.pause}
            disabled={!a.canPause}
            aria-pressed={a.paused}
            aria-label={a.paused ? 'Resume session' : 'Pause session'}
            className="rounded-lg bg-gray-200 px-3 py-2 text-sm text-gray-800 hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:opacity-40"
          >
            {a.paused ? 'Resume' : 'Pause'}
          </button>

          <button
            onClick={a.stopSpeaking}
            disabled={!a.ttsSpeaking && !a.ttsPaused}
            aria-label="Stop speech playback"
            className="rounded-lg bg-gray-200 px-3 py-2 text-sm text-gray-800 hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:opacity-40"
          >
            Stop speech
          </button>

          <label className="ml-auto flex items-center gap-1 text-xs text-gray-600">
            Speech speed
            <select
              aria-label="Speech playback speed"
              value={a.rate}
              onChange={(e) => a.changeRate(Number(e.target.value))}
              className="rounded border border-gray-300 px-1 py-1"
            >
              <option value={0.75}>0.75×</option>
              <option value={1}>1×</option>
              <option value={1.25}>1.25×</option>
              <option value={1.5}>1.5×</option>
            </select>
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            onClick={a.clearSession}
            disabled={!a.hasSessionData}
            aria-label="Clear session data: ends the session and erases the conversation and answers held by this panel"
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:opacity-40"
          >
            Clear session data
          </button>
          <span className="text-xs text-gray-500">Answers already typed into the page are not removed.</span>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          Voice controls: say “Start assistant”, “Mic”, “Pause”, “Resume”, “Stop speech” or “Cancel”. The microphone stays on while this panel is open.
        </p>
      </footer>
    </main>
  )
}
