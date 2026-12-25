// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SerializableForm } from '../shared/browser/forms'

/**
 * Session-management tests for the controller hook, with fake speech I/O and a
 * fake content-script bridge. No browser, microphone or network involved.
 */

const fakes = vi.hoisted(() => {
  type TtsCb = { onStateChange?: (s: 'idle' | 'speaking' | 'paused') => void }
  type SttCb = { onTranscript?: (t: string) => void; onStateChange?: (s: string, d?: string) => void }

  class FakeTts {
    static last: FakeTts
    state: 'idle' | 'speaking' | 'paused' = 'idle'
    spoken: string[] = []
    private resolver: (() => void) | null = null
    constructor(private cb: TtsCb) {
      FakeTts.last = this
    }
    get isSpeaking() {
      return this.state !== 'idle'
    }
    speak(text: string) {
      this.stop()
      this.spoken.push(text)
      this.state = 'speaking'
      this.cb.onStateChange?.('speaking')
      return new Promise<void>((resolve) => {
        this.resolver = resolve
      })
    }
    /** Test helper: the current utterance finished playing. */
    finish() {
      const r = this.resolver
      this.resolver = null
      this.state = 'idle'
      this.cb.onStateChange?.('idle')
      r?.()
    }
    pause() {
      if (this.state === 'speaking') {
        this.state = 'paused'
        this.cb.onStateChange?.('paused')
      }
    }
    resume() {
      if (this.state === 'paused') {
        this.state = 'speaking'
        this.cb.onStateChange?.('speaking')
      }
    }
    stop() {
      const was = this.state !== 'idle'
      this.state = 'idle'
      const r = this.resolver
      this.resolver = null
      if (was) this.cb.onStateChange?.('idle')
      r?.()
    }
    setRate() {}
  }

  class FakeStt {
    static last: FakeStt
    static all: FakeStt[] = []
    starts = 0
    aborts = 0
    constructor(public cb: SttCb) {
      FakeStt.last = this
      FakeStt.all.push(this)
    }
    start() {
      this.starts++
    }
    stop() {}
    abort() {
      this.aborts++
    }
    dispose() {}
  }

  const cue = { prime: vi.fn(), play: vi.fn(), dispose: vi.fn() }
  return { FakeTts, FakeStt, cue }
})

vi.mock('../shared/speech/tts', () => ({ SpeechOutput: fakes.FakeTts }))
vi.mock('../shared/speech/stt', () => ({ SpeechInput: fakes.FakeStt }))
vi.mock('../shared/speech/listeningCue', () => ({ ListeningCue: class { prime = fakes.cue.prime; play = fakes.cue.play; dispose = fakes.cue.dispose } }))

import { useAssistant } from './useAssistant'

const FORM: SerializableForm = {
  id: 'f',
  fields: [
    { key: 'name', kind: 'text', label: 'Full name', required: true, options: [] },
    { key: 'nick', kind: 'text', label: 'Nickname', required: false, options: [] },
    { key: 'email', kind: 'email', label: 'Email', required: true, options: [] },
  ],
}

/** Scriptable stand-in for the content script. */
const bridge = {
  fill: (_msg?: { fieldKey: string; value: unknown }): unknown | Promise<unknown> => ({ ok: true }),
  submits: 0,
  /** Override GET_FORMS (e.g. to simulate dependent option changes). */
  forms: undefined as undefined | (() => SerializableForm[]),
  fills: [] as { fieldKey: string; value: unknown }[],
  /** Values returned by GET_VALUES (the "DOM" read-back at review time). */
  values: [] as { key: string; label: string; value: string }[],
  initialValues: [] as { key: string; label: string; value: string }[],
}

beforeEach(() => {
  bridge.fill = () => ({ ok: true })
  bridge.submits = 0
  bridge.forms = undefined
  bridge.fills = []
  bridge.values = []
  bridge.initialValues = []
  ;(globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {},
    tabs: {
      query: (_q: unknown, cb: (tabs: { id: number }[]) => void) => cb([{ id: 1 }]),
      sendMessage: (_id: number, msg: { type: string; formId?: string; fieldKey?: string; value?: unknown }, cb: (r: unknown) => void) => {
        void (async () => {
          switch (msg.type) {
            case 'GET_FORMS':
              return cb(bridge.forms ? bridge.forms() : [FORM])
            case 'GET_VALUES':
              return cb(msg.formId ? bridge.initialValues : bridge.values)
            case 'FILL_FIELD':
              bridge.fills.push({ fieldKey: msg.fieldKey ?? '', value: msg.value })
              return cb(await bridge.fill({ fieldKey: msg.fieldKey ?? '', value: msg.value }))
            case 'SUBMIT_FORM':
              bridge.submits++
              return cb({ ok: true })
            default:
              return cb({ ok: false })
          }
        })()
      },
    },
  }
})

afterEach(() => {
  delete (globalThis as unknown as { chrome?: unknown }).chrome
})

const tts = () => fakes.FakeTts.last
const stt = () => fakes.FakeStt.last

/** Let queued promise callbacks and React updates settle. */
async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

async function finishSpeech() {
  await act(async () => {
    tts().finish()
  })
  await flush()
}

async function say(text: string) {
  await act(async () => {
    stt().cb.onTranscript?.(text)
  })
  await flush()
}

/** Speak an answer, sit through the spoken confirmation and the next question, and land in LISTENING. */
async function answer(text: string) {
  await say(text)
  await finishSpeech() // "Done — <field> is set to ..."
  await finishSpeech() // next question
}

/** Start the assistant and get to LISTENING on the first field. */
async function startListening() {
  const hook = renderHook(() => useAssistant())
  await act(async () => hook.result.current.start())
  await flush()
  expect(hook.result.current.machineState).toBe('ANNOUNCING_FIELD')
  await finishSpeech()
  expect(hook.result.current.machineState).toBe('LISTENING')
  return hook
}

describe('start', () => {
  it('goes straight to review when every field already has a valid value', async () => {
    bridge.initialValues = [
      { key: 'name', label: 'Full name', value: 'Jane Doe' },
      { key: 'nick', label: 'Nickname', value: 'Jay' },
      { key: 'email', label: 'Email', value: 'jane@example.com' },
    ]
    bridge.values = bridge.initialValues
    const hook = renderHook(() => useAssistant())
    await act(async () => hook.result.current.start())
    await flush()
    expect(hook.result.current.machineState).toBe('REVIEWING_FORM')
    expect(bridge.fills).toHaveLength(0)
  })

  it('starts at the first unfilled or invalid field and preserves later valid values', async () => {
    bridge.initialValues = [
      { key: 'name', label: 'Full name', value: 'Jane Doe' },
      { key: 'nick', label: 'Nickname', value: '' },
      { key: 'email', label: 'Email', value: 'jane@example.com' },
    ]
    const { result } = await startListening()
    expect(result.current.currentField?.key).toBe('nick')
    expect(result.current.progress).toEqual({ done: 2, total: 3 })
  })

  it('re-reads the page after cancellation and restart', async () => {
    const { result } = await startListening()
    await act(async () => result.current.cancel())
    await flush()
    bridge.initialValues = [{ key: 'name', label: 'Full name', value: 'Jane Doe' }]
    await act(async () => result.current.start())
    await flush()
    expect(result.current.currentField?.key).toBe('nick')
  })

  it('asks again for an invalid existing value', async () => {
    bridge.initialValues = [{ key: 'email', label: 'Email', value: 'invalid' }, { key: 'name', label: 'Full name', value: 'Jane Doe' }, { key: 'nick', label: 'Nickname', value: 'Jay' }]
    const { result } = await startListening()
    expect(result.current.currentField?.key).toBe('email')
  })

  it('plays one cue when the answer mic actually starts listening', async () => {
    fakes.cue.play.mockClear()
    await startListening()
    expect(fakes.cue.play).not.toHaveBeenCalled()
    await act(async () => {
      stt().cb.onStateChange?.('listening')
      stt().cb.onStateChange?.('listening') // recognition restart
    })
    expect(fakes.cue.play).toHaveBeenCalledTimes(1)
  })

  it('detects the form, announces the first field, then listens', async () => {
    const { result } = await startListening()
    expect(result.current.currentField?.key).toBe('name')
    expect(result.current.progress).toEqual({ done: 0, total: 3 })
    expect(result.current.canPause).toBe(true)
    expect(result.current.paused).toBe(false)
    expect(stt().starts).toBe(1)
  })
})

describe('pause and resume', () => {
  it('while listening: silences the mic, ignores speech, and reopens the mic on resume', async () => {
    const { result } = await startListening()

    await act(async () => result.current.pause())
    expect(result.current.paused).toBe(true)
    expect(stt().aborts).toBeGreaterThan(0)
    const startsBefore = stt().starts

    await say('Jane Doe') // arrives during the pause
    expect(result.current.machineState).toBe('LISTENING')
    expect(result.current.chat.some((c) => c.role === 'user')).toBe(false)

    await act(async () => result.current.resume())
    expect(result.current.paused).toBe(false)
    expect(result.current.machineState).toBe('LISTENING')
    expect(stt().starts).toBe(startsBefore + 1)

    await say('Jane Doe')
    expect(result.current.machineState).toBe('CONFIRMING_FIELD') // answer accepted after resume
    expect(result.current.progress.done).toBe(1)
  })

  it('while the assistant is speaking: pauses the speech and carries on after resume', async () => {
    const hook = renderHook(() => useAssistant())
    await act(async () => hook.result.current.start())
    await flush()
    expect(hook.result.current.machineState).toBe('ANNOUNCING_FIELD')

    await act(async () => hook.result.current.pause())
    expect(tts().state).toBe('paused')

    await act(async () => hook.result.current.resume())
    expect(tts().state).toBe('speaking')
    expect(hook.result.current.machineState).toBe('ANNOUNCING_FIELD')

    await finishSpeech()
    expect(hook.result.current.machineState).toBe('LISTENING')
  })

  it('holds back a result that arrives mid-pause and applies it on resume', async () => {
    let finishFill: (v: unknown) => void = () => {}
    bridge.fill = () => new Promise((resolve) => (finishFill = resolve))

    const { result } = await startListening()
    await say('Jane Doe')
    expect(result.current.machineState).toBe('FILLING_FIELD')

    await act(async () => result.current.pause())
    await act(async () => finishFill({ ok: true })) // page answers while paused
    await flush()
    expect(result.current.machineState).toBe('FILLING_FIELD') // machine has not advanced
    expect(result.current.progress.done).toBe(1) // but the page was filled, so it is recorded

    await act(async () => result.current.resume())
    await flush()
    expect(result.current.machineState).toBe('CONFIRMING_FIELD')
    expect(result.current.progress.done).toBe(1)
  })

  it('does not start speaking during a pause; speaks after resume', async () => {
    bridge.fill = () => ({ ok: false, error: 'page said no' })
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const original = bridge.fill
    bridge.fill = async () => {
      await gate
      return original()
    }

    const { result } = await startListening()
    await say('Jane Doe')
    await act(async () => result.current.pause())
    const spokenBefore = tts().spoken.length

    await act(async () => release()) // fill fails while paused -> wants to say "I couldn't fill..."
    await flush()
    expect(tts().spoken.length).toBe(spokenBefore) // nothing spoken during the pause

    await act(async () => result.current.resume())
    await flush()
    expect(tts().spoken.at(-1)).toMatch(/couldn't fill Full name/)
  })

  it('pause is a no-op with no session, and resume is a no-op when not paused', async () => {
    const { result } = renderHook(() => useAssistant())
    expect(result.current.canPause).toBe(false)
    await act(async () => result.current.pause())
    expect(result.current.paused).toBe(false)
    await act(async () => result.current.resume())
    expect(result.current.paused).toBe(false)

    await act(async () => result.current.start())
    await flush()
    await act(async () => result.current.resume()) // active, not paused
    expect(result.current.paused).toBe(false)
  })

  it('the Mic button does nothing while paused', async () => {
    const { result } = await startListening()
    await act(async () => result.current.pause())
    const starts = stt().starts
    await act(async () => result.current.toggleListen())
    expect(stt().starts).toBe(starts)
  })
})

describe('cancel', () => {
  it('stops speech and discards session data', async () => {
    const { result } = await startListening()
    await say('Jane Doe')
    expect(result.current.progress.done).toBe(1)

    await act(async () => result.current.cancel())
    await flush()
    expect(result.current.machineState).toBe('CANCELLED')
    expect(result.current.currentField).toBeNull()
    expect(result.current.canPause).toBe(false)
    expect(result.current.progress).toEqual({ done: 0, total: 0 })
    expect(stt().aborts).toBeGreaterThan(0)
  })

  it('works while paused and clears the pause', async () => {
    const { result } = await startListening()
    await act(async () => result.current.pause())
    await act(async () => result.current.cancel())
    await flush()
    expect(result.current.machineState).toBe('CANCELLED')
    expect(result.current.paused).toBe(false)
  })

  it('ignores speech after cancelling', async () => {
    const { result } = await startListening()
    await act(async () => result.current.cancel())
    await flush()
    const chatLen = result.current.chat.length
    await say('Jane Doe')
    expect(result.current.machineState).toBe('CANCELLED')
    expect(result.current.chat.length).toBe(chatLen + 1) // only the echo of what was heard, no progress
    expect(result.current.progress.done).toBe(0)
  })

  it('the spoken "cancel" command ends the session the same way', async () => {
    const { result } = await startListening()
    await say('cancel')
    await flush()
    expect(result.current.machineState).toBe('CANCELLED')
    expect(result.current.currentField).toBeNull()
    expect(stt().aborts).toBeGreaterThan(0)
    expect(tts().spoken.at(-1)).toMatch(/Session cancelled/)
  })

  it('does nothing when there is nothing to cancel', async () => {
    const { result } = renderHook(() => useAssistant())
    await act(async () => result.current.cancel())
    expect(result.current.machineState).toBe('IDLE')
  })

  it('never submits', async () => {
    const { result } = await startListening()
    await act(async () => result.current.cancel())
    await flush()
    expect(bridge.submits).toBe(0)
  })
})

describe('clear session data', () => {
  it('wipes the conversation, progress and machine, from any point', async () => {
    const { result } = await startListening()
    await say('Jane Doe')
    expect(result.current.hasSessionData).toBe(true)

    await act(async () => result.current.clearSession())
    expect(result.current.machineState).toBe('IDLE')
    expect(result.current.chat).toEqual([])
    expect(result.current.progress).toEqual({ done: 0, total: 0 })
    expect(result.current.currentField).toBeNull()
    expect(result.current.paused).toBe(false)
    expect(result.current.hasSessionData).toBe(false)
  })

  it('works while paused', async () => {
    const { result } = await startListening()
    await act(async () => result.current.pause())
    await act(async () => result.current.clearSession())
    expect(result.current.machineState).toBe('IDLE')
    expect(result.current.paused).toBe(false)
    expect(result.current.canPause).toBe(false)
  })

  it('a new session after clearing starts from scratch', async () => {
    const { result } = await startListening()
    await say('Jane Doe')
    await act(async () => result.current.clearSession())

    await act(async () => result.current.start())
    await flush()
    expect(result.current.progress).toEqual({ done: 0, total: 3 })
    expect(result.current.currentField?.key).toBe('name')
  })

  it('is safe on an idle assistant', async () => {
    const { result } = renderHook(() => useAssistant())
    await act(async () => result.current.clearSession())
    expect(result.current.machineState).toBe('IDLE')
  })
})

describe('go back / skip keep progress accurate', () => {
  it('skip advances progress for an optional field; required fields cannot be skipped', async () => {
    const { result } = await startListening()
    await answer('Jane Doe')
    expect(result.current.currentField?.key).toBe('nick')

    await say('skip')
    expect(result.current.progress.done).toBe(2) // name filled + nick skipped
    await finishSpeech() // re-announce: now "Email"
    expect(result.current.currentField?.key).toBe('email')
    expect(result.current.machineState).toBe('LISTENING')

    await say('skip') // required: refused out loud, then asked again
    expect(tts().spoken.at(-1)).toMatch(/Email is required/)
    await finishSpeech() // the refusal
    await finishSpeech() // re-announce
    expect(result.current.currentField?.key).toBe('email')
    expect(result.current.progress.done).toBe(2)
  })

  it('go back re-opens the previous answer and lowers the count', async () => {
    const { result } = await startListening()
    await answer('Jane Doe')
    expect(result.current.progress.done).toBe(1)

    await say('go back')
    expect(result.current.progress.done).toBe(0)
    expect(result.current.currentField?.key).toBe('name')
  })
})

describe('typed answers (browsers without speech recognition)', () => {
  it('a typed answer is handled like a spoken one', async () => {
    const { result } = await startListening()
    await act(async () => result.current.submitText('Jane Doe'))
    await flush()
    expect(result.current.progress.done).toBe(1)
    expect(result.current.machineState).toBe('CONFIRMING_FIELD')
    expect(result.current.chat.some((c) => c.role === 'user' && c.text === 'Jane Doe')).toBe(true)
  })

  it('typing interrupts a question that is still being read out', async () => {
    const hook = renderHook(() => useAssistant())
    await act(async () => hook.result.current.start())
    await flush()
    expect(hook.result.current.machineState).toBe('ANNOUNCING_FIELD')
    expect(tts().state).toBe('speaking')

    await act(async () => hook.result.current.submitText('Jane Doe'))
    await flush()
    expect(hook.result.current.progress.done).toBe(1)
    expect(hook.result.current.machineState).toBe('CONFIRMING_FIELD')
  })

  it('ignores blank input and input while paused', async () => {
    const { result } = await startListening()
    await act(async () => result.current.submitText('   '))
    expect(result.current.chat.some((c) => c.role === 'user')).toBe(false)

    await act(async () => result.current.pause())
    await act(async () => result.current.submitText('Jane Doe'))
    await flush()
    expect(result.current.progress.done).toBe(0)
    expect(result.current.machineState).toBe('LISTENING')
  })

  it('reports speech as unsupported and says so, while typed answers keep working', async () => {
    const { result } = await startListening()
    expect(result.current.speechSupported).toBe(true)

    await act(async () => {
      stt().cb.onStateChange?.('unsupported', 'Speech recognition is not supported in this browser.')
    })
    expect(result.current.speechSupported).toBe(false)
    expect(result.current.chat.some((c) => c.role === 'system' && /type your answers/i.test(c.text))).toBe(true)

    await act(async () => result.current.submitText('Jane Doe'))
    await flush()
    expect(result.current.progress.done).toBe(1)
  })

  it('explains a blocked recognition service out loud without blaming the microphone', async () => {
    const { result } = await startListening()
    await act(async () => {
      stt().cb.onStateChange?.('service-blocked', 'Speech recognition is blocked in this browser. You can type your answers instead.')
    })
    expect(result.current.sttState).toBe('service-blocked')
    expect(result.current.micDenied).toBe(false)
    expect(result.current.speechSupported).toBe(true) // the typed box is shown by the UI for this state
    expect(tts().spoken.at(-1)).toMatch(/blocked/)
  })
})

// ---------------------------------------------------------------------------
// Phase 5: end-to-end interpretation integration
// ---------------------------------------------------------------------------

const OPTFORM: SerializableForm = {
  id: 'f',
  fields: [
    {
      key: 'country',
      kind: 'select',
      label: 'Country',
      required: true,
      options: [
        { value: '', label: 'Select a country…' },
        { value: 'CA', label: 'Canada' },
        { value: 'US', label: 'United States' },
      ],
    },
    {
      key: 'province',
      kind: 'select',
      label: 'Province',
      required: true,
      options: [
        { value: 'QC', label: 'Quebec' },
        { value: 'ON', label: 'Ontario' },
      ],
    },
    { key: 'nick', kind: 'text', label: 'Nickname', required: false, options: [] },
  ],
}

const OPTFORM_US: SerializableForm = {
  ...OPTFORM,
  fields: OPTFORM.fields.map((f) =>
    f.key === 'province'
      ? {
          ...f,
          options: [
            { value: 'NY', label: 'New York' },
            { value: 'CA', label: 'California' },
            { value: 'TX', label: 'Texas' },
          ],
        }
      : f,
  ),
}

describe('phase 5: interpretation integration', () => {
  it('fills a multi-field utterance and auto-fills the later field', async () => {
    bridge.forms = () => [OPTFORM]
    const { result } = await startListening()
    expect(result.current.currentField?.key).toBe('country')

    await say('Canada, Quebec')
    await finishSpeech() // confirm country
    await finishSpeech() // announce nickname (province auto-filled silently)

    const provinceFill = bridge.fills.find((f) => f.fieldKey === 'province')
    expect(bridge.fills.find((f) => f.fieldKey === 'country')?.value).toBe('CA')
    expect(provinceFill?.value).toBe('QC')
    expect(result.current.progress.done).toBe(2)
    expect(result.current.currentField?.key).toBe('nick')
    expect(result.current.chat.some((c) => c.text.includes('Also filled Province: QC'))).toBe(true)
  })

  it('a correction for the previous field updates it and returns to the current position', async () => {
    bridge.forms = () => [OPTFORM]
    const { result } = await startListening()
    await answer('Canada')
    expect(result.current.currentField?.key).toBe('province')

    await say('actually I meant the United States')
    await finishSpeech() // confirm corrected country
    await finishSpeech() // re-announce province

    const countryFills = bridge.fills.filter((f) => f.fieldKey === 'country')
    expect(countryFills.at(-1)?.value).toBe('US')
    expect(result.current.progress.done).toBe(1)
    expect(result.current.currentField?.key).toBe('province')
    expect(tts().spoken.at(-1)).toMatch(/Province/)
  })

  it('refreshes dependent options after a fill (province follows country)', async () => {
    let us = false
    bridge.forms = () => [us ? OPTFORM_US : OPTFORM]
    bridge.fill = (msg) => {
      if (msg?.fieldKey === 'country') us = true
      return { ok: true }
    }
    const { result } = await startListening()

    await answer('the United States')
    expect(result.current.currentField?.key).toBe('province')

    // "New York" only exists after the dependent refresh — without it this clarifies.
    await say('New York')
    await finishSpeech()
    await finishSpeech()

    expect(bridge.fills.find((f) => f.fieldKey === 'province')?.value).toBe('NY')
    expect(result.current.progress.done).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// Phase 6: review, pre-submission check, explicit confirmation
// ---------------------------------------------------------------------------

const GOOD_VALUES = [
  { key: 'name', label: 'Full name', value: 'Jane Doe' },
  { key: 'nick', label: 'Nickname', value: '' },
  { key: 'email', label: 'Email', value: 'jane@example.com' },
]

const BAD_VALUES = GOOD_VALUES.map((v) => (v.key === 'email' ? { ...v, value: 'not-an-email' } : v))

/** Answer all three FORM fields and land in AWAITING_SUBMISSION_CONFIRMATION. */
async function reachAwaiting() {
  const hook = await startListening()
  await answer('Jane Doe')
  await say('skip') // optional nickname
  await finishSpeech() // re-announce email
  await answer('jane at example dot com')
  await finishSpeech() // "Done — email"
  await finishSpeech() // review summary (or pre-submission problem)
  await finishSpeech() // awaiting prompt — only when review passed
  return hook
}

describe('phase 6: review and submission', () => {
  it('never submits without explicit confirmation', async () => {
    bridge.values = GOOD_VALUES
    const { result } = await reachAwaiting()
    expect(result.current.machineState).toBe('AWAITING_SUBMISSION_CONFIRMATION')
    expect(bridge.submits).toBe(0)

    await say('what is the weather today') // unclear
    await finishSpeech() // "I did not catch that"
    expect(result.current.machineState).toBe('AWAITING_SUBMISSION_CONFIRMATION')
    expect(bridge.submits).toBe(0)

    await say('no') // reject -> back to review -> awaiting again
    await finishSpeech() // review summary
    await finishSpeech() // awaiting prompt
    expect(result.current.machineState).toBe('AWAITING_SUBMISSION_CONFIRMATION')
    expect(bridge.submits).toBe(0)

    await say('yes')
    await flush()
    await finishSpeech() // "The form was submitted"
    expect(result.current.machineState).toBe('COMPLETED')
    expect(bridge.submits).toBe(1)
  })

  it('pre-submission check sends the user back to fix an invalid answer', async () => {
    bridge.values = BAD_VALUES
    const hook = renderHook(() => useAssistant())
    await act(async () => hook.result.current.start())
    await flush()
    await finishSpeech() // announce name

    await answer('Jane Doe')
    await say('skip')
    await finishSpeech() // announce email
    await answer('jane at example dot com')
    await finishSpeech() // "Done — email"
    await finishSpeech() // pre-submission problem message

    const { result } = hook
    expect(result.current.chat.some((c) => c.text.includes('found a problem'))).toBe(true)
    expect(result.current.chat.some((c) => c.text.includes('Email'))).toBe(true)
    expect(result.current.currentField?.key).toBe('email') // re-asked, not skipped to review
    expect(bridge.submits).toBe(0)

    // Fix it: the DOM now reports a valid email, answer again, review passes.
    bridge.values = GOOD_VALUES
    await answer('jane at example dot com')
    await finishSpeech()
    await finishSpeech()
    await finishSpeech()
    expect(result.current.machineState).toBe('AWAITING_SUBMISSION_CONFIRMATION')

    await say('yes')
    await flush()
    await finishSpeech()
    expect(result.current.machineState).toBe('COMPLETED')
    expect(bridge.submits).toBe(1)
  })

  it('a required field missing from the DOM is reported before submission', async () => {
    bridge.values = GOOD_VALUES.filter((v) => v.key !== 'email')
    const hook = renderHook(() => useAssistant())
    await act(async () => hook.result.current.start())
    await flush()
    await finishSpeech()
    await answer('Jane Doe')
    await say('skip')
    await finishSpeech()
    await answer('jane at example dot com')
    await finishSpeech() // done
    await finishSpeech() // problem: Email required but empty

    expect(hook.result.current.chat.some((c) => c.text.includes('required but has no answer'))).toBe(true)
    expect(hook.result.current.currentField?.key).toBe('email')
    expect(bridge.submits).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Phase 7: conversational edge cases
// ---------------------------------------------------------------------------

describe('phase 7: conversational edges', () => {
  it('an invalid answer triggers clarification and re-asks, never a guess', async () => {
    const { result } = await startListening()
    await answer('Jane Doe')
    await say('skip')
    await finishSpeech() // announce email
    expect(result.current.currentField?.key).toBe('email')

    await say('not an email')
    await finishSpeech() // clarification question
    await finishSpeech() // re-announce email
    expect(result.current.machineState).toBe('LISTENING')
    expect(result.current.currentField?.key).toBe('email')
    expect(result.current.progress.done).toBe(2) // nothing filled for email
    expect(result.current.chat.some((c) => c.text.includes('email address'))).toBe(true)

    // Recovery: a valid answer still works afterwards.
    await answer('jane at example dot com')
    expect(result.current.progress.done).toBe(3)
  })

  it('the repeat command re-announces the current question', async () => {
    const { result } = await startListening()
    await answer('Jane Doe')
    await finishSpeech() // announce nickname -> LISTENING

    const before = tts().spoken.length
    await say('repeat')
    await finishSpeech() // re-announced question
    expect(result.current.machineState).toBe('LISTENING')
    expect(tts().spoken.length).toBe(before + 1)
    expect(tts().spoken.at(-1)).toMatch(/Nickname/)
  })

  it('pressing Mic while the assistant speaks barges in and starts listening', async () => {
    const hook = renderHook(() => useAssistant())
    await act(async () => hook.result.current.start())
    await flush()
    expect(hook.result.current.machineState).toBe('ANNOUNCING_FIELD')
    expect(tts().state).toBe('speaking')

    await act(async () => hook.result.current.toggleListen())
    await flush()
    expect(hook.result.current.machineState).toBe('LISTENING')
    expect(stt().starts).toBeGreaterThan(0)
  })
})

describe('voice controls', () => {
  it('"start assistant" heard while idle starts a session', () => {
    const { result } = renderHook(() => useAssistant())
    const controls = fakes.FakeStt.all.at(-2)!
    act(() => controls.cb.onTranscript?.('Start assistant.'))
    expect(result.current.phase).not.toBe('idle')
  })
})
