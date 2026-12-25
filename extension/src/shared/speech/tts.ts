/**
 * Text-to-speech wrapper around window.speechSynthesis.
 * Chrome requires utterances to be short-ish; long text is chunked on sentence boundaries.
 */

export type TtsState = 'idle' | 'speaking' | 'paused'

export interface TtsCallbacks {
  onStateChange?: (state: TtsState) => void
}

const MAX_CHUNK = 200

/** Keep the pronoun from being read as the country abbreviation by some voices. */
export function prepareSpeech(text: string): string {
  return text.replace(/\bhear about us\b/gi, 'hear about uhs')
}
const HIGH_QUALITY_VOICE_HINTS = [
  'neural',
  'natural',
  'enhanced',
  'premium',
  'wavenet',
]

function voiceScore(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase()
  const language = voice.lang.toLowerCase()
  const qualityScore = HIGH_QUALITY_VOICE_HINTS.reduce(
    (score, hint) => score + (name.includes(hint) ? 2 : 0),
    0,
  )
  const usEnglishScore = language === 'en-us' ? 1 : 0
  const googleUsEnglishScore = name.includes('google us english') ? 1 : 0
  return qualityScore * 10 + usEnglishScore * 2 + googleUsEnglishScore
}

function chunkText(text: string): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text]
  const chunks: string[] = []
  let current = ''
  for (const s of sentences) {
    if ((current + s).length > MAX_CHUNK && current) {
      chunks.push(current.trim())
      current = s
    } else {
      current += s
    }
  }
  if (current.trim()) chunks.push(current.trim())
  return chunks
}

export class SpeechOutput {
  private callbacks: TtsCallbacks
  private queue: SpeechSynthesisUtterance[] = []
  private state: TtsState = 'idle'
  private rate = 1
  private voice: SpeechSynthesisVoice | null = null
  private voiceSearched = false
  private resolveCurrent: (() => void) | null = null
  /**
   * Bumped by every speak() and stop(). Browsers report a cancelled utterance
   * asynchronously (Firefox and Chromium both fire an error/end event after
   * cancel()), so callbacks from an older run must not advance or finish the
   * current one.
   */
  private generation = 0

  constructor(callbacks: TtsCallbacks = {}) {
    this.callbacks = callbacks
  }

  get isSpeaking() {
    return this.state !== 'idle'
  }

  get currentRate() {
    return this.rate
  }

  setRate(rate: number) {
    this.rate = rate
    if (this.state === 'speaking') {
      // Rate applies to the next utterance; restart current for immediacy.
      speechSynthesis.pause()
      speechSynthesis.resume()
    }
  }

  /** Prefer higher-quality English voices, then fall back to the browser default. */
  private pickVoice() {
    if (this.voiceSearched) return
    const voices = speechSynthesis.getVoices?.() ?? []
    if (voices.length === 0) return // not loaded yet — retry on the next speak()
    this.voiceSearched = true
    const en = voices
      .filter((v) => v.lang.toLowerCase().startsWith('en'))
      .sort((a, b) => voiceScore(b) - voiceScore(a))
    this.voice = en[0] ?? null
  }

  /** Speak text; resolves when finished, stopped, or errored. */
  speak(text: string): Promise<void> {
    this.stop()
    this.pickVoice()
    const chunks = chunkText(prepareSpeech(text))
    if (chunks.length === 0) return Promise.resolve()

    const generation = ++this.generation
    return new Promise((resolve) => {
      this.resolveCurrent = resolve
      const speakNext = (i: number) => {
        if (generation !== this.generation) return // superseded or stopped
        if (i >= chunks.length) {
          this.setState('idle')
          resolve()
          return
        }
        const u = new SpeechSynthesisUtterance(chunks[i])
        u.lang = 'en-US'
        if (this.voice) u.voice = this.voice
        u.rate = this.rate
        u.onend = () => speakNext(i + 1)
        u.onerror = () => speakNext(i + 1)
        this.queue.push(u)
        this.setState('speaking')
        speechSynthesis.speak(u)
      }
      speakNext(0)
    })
  }

  pause() {
    if (this.state === 'speaking') {
      speechSynthesis.pause()
      this.setState('paused')
    }
  }

  resume() {
    if (this.state === 'paused') {
      speechSynthesis.resume()
      this.setState('speaking')
    }
  }

  stop() {
    this.generation++
    // A cancel() issued while paused can leave the synthesizer paused, so the next
    // utterance never plays. Resume first.
    if (this.state === 'paused') speechSynthesis.resume()
    speechSynthesis.cancel()
    this.queue = []
    if (this.state !== 'idle') {
      this.setState('idle')
      this.resolveCurrent?.()
      this.resolveCurrent = null
    }
  }

  private setState(s: TtsState) {
    this.state = s
    this.callbacks.onStateChange?.(s)
  }
}
