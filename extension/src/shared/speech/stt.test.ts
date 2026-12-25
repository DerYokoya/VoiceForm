// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SpeechInput, type SttState } from './stt'

/** Minimal fake of the Web Speech recognizer; the test fires its events. */
class FakeRecognition {
  static last: FakeRecognition
  continuous = false
  interimResults = false
  lang = ''
  maxAlternatives = 1
  starts = 0
  aborts = 0
  onstart: (() => void) | null = null
  onspeechend: (() => void) | null = null
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognition.last = this
  }
  start() {
    this.starts++
    this.onstart?.()
  }
  stop() {}
  abort() {
    this.aborts++
  }
  /** Deliver one final phrase, then end, like a browser does after the user stops talking. */
  hear(text: string) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] })
    this.onend?.()
  }
}

function install(kind: 'unprefixed' | 'webkit' | 'none') {
  const w = window as unknown as Record<string, unknown>
  delete w.SpeechRecognition
  delete w.webkitSpeechRecognition
  if (kind === 'unprefixed') w.SpeechRecognition = FakeRecognition
  if (kind === 'webkit') w.webkitSpeechRecognition = FakeRecognition
}

let states: [SttState, string | undefined][]
let transcripts: string[]
const make = () =>
  new SpeechInput({
    onStateChange: (s, d) => states.push([s, d]),
    onTranscript: (t) => transcripts.push(t),
  })

beforeEach(() => {
  states = []
  transcripts = []
  install('unprefixed')
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  })
})

afterEach(() => {
  install('none')
  Reflect.deleteProperty(navigator, 'mediaDevices')
})

async function startMic(stt: SpeechInput) {
  stt.start()
  await vi.waitFor(() => expect(FakeRecognition.last.starts).toBeGreaterThan(0))
}

describe('browser support detection', () => {
  it('uses the unprefixed SpeechRecognition (Firefox 160+, current Chromium)', () => {
    install('unprefixed')
    expect(make().supported).toBe(true)
  })

  it('falls back to webkitSpeechRecognition (older Chromium, Safari)', () => {
    install('webkit')
    expect(make().supported).toBe(true)
  })

  it('reports unsupported when neither exists (Firefox for Android, Firefox < 160)', () => {
    install('none')
    const stt = make()
    expect(stt.supported).toBe(false)
    expect(stt.state).toBe('unsupported')
    expect(states[0][0]).toBe('unsupported')
  })

  it('start/stop/abort are harmless without support', () => {
    install('none')
    const stt = make()
    expect(() => {
      stt.start()
      stt.stop()
      stt.abort()
      stt.dispose()
    }).not.toThrow()
  })
})

describe('listening cycle', () => {
  it('delivers the final transcript when recognition ends', async () => {
    const stt = make()
    await startMic(stt)
    FakeRecognition.last.hear('hello there')
    expect(transcripts).toEqual(['hello there'])
  })

  it('can listen again for the next question after a phrase ends on its own', async () => {
    const stt = make()
    await startMic(stt)
    FakeRecognition.last.hear('first answer')

    stt.start() // next question
    expect(FakeRecognition.last.starts).toBe(2)
    FakeRecognition.last.hear('second answer')
    expect(transcripts).toEqual(['first answer', 'second answer'])
  })

  it('can listen again after a no-speech timeout', async () => {
    const stt = make()
    await startMic(stt)
    FakeRecognition.last.onerror?.({ error: 'no-speech' })
    FakeRecognition.last.onend?.()
    stt.start()
    expect(FakeRecognition.last.starts).toBe(2)
  })

  it('abort() discards a pending transcript', async () => {
    const stt = make()
    await startMic(stt)
    FakeRecognition.last.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'partial' }], { isFinal: true })] })
    stt.abort()
    FakeRecognition.last.onend?.()
    expect(transcripts).toEqual([])
  })

  it('ignores a second start() while already listening', async () => {
    const stt = make()
    await startMic(stt)
    stt.start()
    expect(FakeRecognition.last.starts).toBe(1)
  })
})

describe('errors', () => {
  it('maps a denied microphone to permission-denied', () => {
    make()
    FakeRecognition.last.onerror?.({ error: 'not-allowed' })
    expect(states.at(-1)).toEqual(['permission-denied', expect.stringMatching(/microphone/i)])
  })

  it('reports a blocked recognition service separately from the microphone', () => {
    // Firefox: speech recognition turned off in AI controls, or the model download declined.
    make()
    FakeRecognition.last.onerror?.({ error: 'service-not-allowed' })
    const [state, detail] = states.at(-1)!
    expect(state).toBe('service-blocked')
    expect(detail).toMatch(/speech recognition/i)
    expect(detail).not.toMatch(/microphone access was denied/i)
  })

  it('treats no-speech and aborted as a quiet return to idle', () => {
    make()
    FakeRecognition.last.onerror?.({ error: 'no-speech' })
    FakeRecognition.last.onerror?.({ error: 'aborted' })
    expect(states.map(([s]) => s)).toEqual(['idle', 'idle'])
  })

  it('surfaces other errors with their code', () => {
    make()
    FakeRecognition.last.onerror?.({ error: 'language-not-supported' })
    expect(states.at(-1)).toEqual(['error', expect.stringContaining('language-not-supported')])
  })
})

vi.setConfig({ testTimeout: 5000 })
