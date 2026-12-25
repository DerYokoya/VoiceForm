import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prepareSpeech, SpeechOutput, type TtsState } from './tts'

/** Fake speechSynthesis that, like real browsers, reports events only when the test says so. */
class FakeUtterance {
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  rate = 1
  voice: SpeechSynthesisVoice | null = null
  constructor(public text: string) {}
}

const synth = {
  spoken: [] as FakeUtterance[],
  calls: [] as string[],
  voices: [] as SpeechSynthesisVoice[],
  getVoices() {
    return this.voices
  },
  speak(u: FakeUtterance) {
    this.spoken.push(u)
    this.calls.push('speak')
  },
  cancel() {
    this.calls.push('cancel')
  },
  pause() {
    this.calls.push('pause')
  },
  resume() {
    this.calls.push('resume')
  },
}

beforeEach(() => {
  synth.spoken = []
  synth.calls = []
  synth.voices = []
  const g = globalThis as Record<string, unknown>
  g.speechSynthesis = synth
  g.SpeechSynthesisUtterance = FakeUtterance
})

afterEach(() => {
  const g = globalThis as Record<string, unknown>
  delete g.speechSynthesis
  delete g.SpeechSynthesisUtterance
})

// Two sentences that exceed one chunk (200 chars), so the text is spoken as two utterances.
const LONG = `${'First sentence '.repeat(9).trim()}. ${'Second sentence '.repeat(9).trim()}.`

function voice(name: string, lang: string, defaultVoice = false): SpeechSynthesisVoice {
  return {
    default: defaultVoice,
    lang,
    localService: true,
    name,
    voiceURI: name,
  }
}

describe('SpeechOutput', () => {
  it('adjusts the pronoun only in the hear-about phrase', () => {
    expect(prepareSpeech('How did you hear about us?')).toBe('How did you hear about uhs?')
    expect(prepareSpeech('Country: US')).toBe('Country: US')
    void new SpeechOutput().speak('How did you hear about us?')
    expect(synth.spoken[0].text).toBe('How did you hear about uhs?')
  })

  it('prefers a natural or neural English voice over a standard US English voice', () => {
    const standardVoice = voice('English (United States)', 'en-US')
    const naturalVoice = voice('Microsoft Aria Online (Natural)', 'en-US')
    synth.voices = [standardVoice, naturalVoice]

    void new SpeechOutput().speak('Hello there.')

    expect(synth.spoken[0].voice).toBe(naturalVoice)
  })

  it('uses the best available English voice and leaves voice selection to the browser otherwise', () => {
    const englishVoice = voice('English (United Kingdom)', 'en-GB')
    synth.voices = [voice('French', 'fr-FR'), englishVoice]

    void new SpeechOutput().speak('Hello there.')
    expect(synth.spoken[0].voice).toBe(englishVoice)

    synth.spoken = []
    synth.voices = [voice('French', 'fr-FR', true)]
    void new SpeechOutput().speak('Bonjour.')
    expect(synth.spoken[0].voice).toBeNull()
  })

  it('speaks chunks in order and resolves when the last one ends', async () => {
    const tts = new SpeechOutput()
    let done = false
    const p = tts.speak(LONG).then(() => (done = true))

    expect(synth.spoken).toHaveLength(1)
    synth.spoken[0].onend?.()
    expect(synth.spoken).toHaveLength(2)
    expect(done).toBe(false)
    synth.spoken[1].onend?.()
    await p
    expect(done).toBe(true)
    expect(tts.isSpeaking).toBe(false)
  })

  it('stop() resolves the pending speak and goes idle', async () => {
    const states: TtsState[] = []
    const tts = new SpeechOutput({ onStateChange: (s) => states.push(s) })
    const p = tts.speak(LONG)
    tts.stop()
    await p
    expect(tts.isSpeaking).toBe(false)
    expect(states.at(-1)).toBe('idle')
  })

  it('a late error from a cancelled utterance does not start the next chunk', async () => {
    const tts = new SpeechOutput()
    const p = tts.speak(LONG)
    const first = synth.spoken[0]
    tts.stop()
    await p

    // Firefox and Chromium report the cancelled utterance asynchronously, after stop().
    first.onerror?.()
    first.onend?.()
    expect(synth.spoken).toHaveLength(1) // the second chunk was never spoken
    expect(tts.isSpeaking).toBe(false)
  })

  it('late events from the old message do not disturb a new one', async () => {
    const tts = new SpeechOutput()
    const old = tts.speak(LONG)
    const oldFirst = synth.spoken[0]

    const next = tts.speak('Short reply.') // implicitly stops the old message
    await old
    expect(synth.spoken).toHaveLength(2)

    oldFirst.onerror?.() // stale
    expect(synth.spoken).toHaveLength(2) // old chunk 2 not spoken
    expect(tts.isSpeaking).toBe(true) // still speaking the new one

    synth.spoken[1].onend?.()
    await next
    expect(tts.isSpeaking).toBe(false)
  })

  it('an error on one chunk moves on to the next', async () => {
    const tts = new SpeechOutput()
    const p = tts.speak(LONG)
    synth.spoken[0].onerror?.()
    expect(synth.spoken).toHaveLength(2)
    synth.spoken[1].onend?.()
    await p
  })

  it('pause and resume only apply in the matching state', () => {
    const tts = new SpeechOutput()
    tts.pause() // idle: ignored
    tts.resume() // idle: ignored
    expect(synth.calls).toEqual([])

    void tts.speak('Hello there.')
    tts.pause()
    expect(synth.calls).toContain('pause')
    tts.resume()
    expect(synth.calls.filter((c) => c === 'resume')).toHaveLength(1)
  })

  it('stop() while paused resumes the synthesizer before cancelling', () => {
    const tts = new SpeechOutput()
    void tts.speak('Hello there.')
    tts.pause()
    synth.calls = []
    tts.stop()
    expect(synth.calls).toEqual(['resume', 'cancel'])
  })

  it('speaking empty text resolves immediately', async () => {
    await new SpeechOutput().speak('   ')
    expect(synth.spoken).toHaveLength(0)
  })
})
