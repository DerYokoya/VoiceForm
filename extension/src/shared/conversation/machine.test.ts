import { describe, expect, it } from 'vitest'
import { ConversationMachine, EVENTS, STATES, type Event, type State } from './machine'

type Row = [from: State, event: Event, to: State]

/**
 * The complete set of valid transitions, written out independently of the
 * implementation. Every (state, event) pair NOT listed here must be rejected.
 */
const VALID: Row[] = [
  ['IDLE', 'START', 'DETECTING_FORM'],
  ['IDLE', 'RESTART', 'IDLE'],

  ['DETECTING_FORM', 'FORM_FOUND', 'ANALYZING_FORM'],
  ['DETECTING_FORM', 'NO_FORM', 'IDLE'],
  ['DETECTING_FORM', 'CANCEL', 'CANCELLED'],
  ['DETECTING_FORM', 'SPEECH_ERROR', 'ERROR'],

  ['ANALYZING_FORM', 'ANALYSIS_DONE', 'ANNOUNCING_FIELD'],
  ['ANALYZING_FORM', 'ALL_FIELDS_DONE', 'REVIEWING_FORM'],
  ['ANALYZING_FORM', 'CANCEL', 'CANCELLED'],
  ['ANALYZING_FORM', 'SPEECH_ERROR', 'ERROR'],

  ['ANNOUNCING_FIELD', 'SPEECH_DONE', 'LISTENING'],
  ['ANNOUNCING_FIELD', 'ALL_FIELDS_DONE', 'REVIEWING_FORM'],
  ['ANNOUNCING_FIELD', 'USER_INTERRUPT', 'LISTENING'],
  ['ANNOUNCING_FIELD', 'CANCEL', 'CANCELLED'],
  ['ANNOUNCING_FIELD', 'SPEECH_ERROR', 'ERROR'],

  ['LISTENING', 'USER_RESPONSE', 'INTERPRETING_RESPONSE'],
  ['LISTENING', 'USER_INTERRUPT', 'HANDLING_COMMAND'],
  ['LISTENING', 'LISTEN_TIMEOUT', 'ANNOUNCING_FIELD'],
  ['LISTENING', 'SPEECH_ERROR', 'ERROR'],
  ['LISTENING', 'CANCEL', 'CANCELLED'],

  ['INTERPRETING_RESPONSE', 'INTERPRETATION_DONE', 'VALIDATING_RESPONSE'],
  ['INTERPRETING_RESPONSE', 'CLARIFY_NEEDED', 'ANNOUNCING_FIELD'],
  ['INTERPRETING_RESPONSE', 'USER_INTERRUPT', 'HANDLING_COMMAND'],
  ['INTERPRETING_RESPONSE', 'CANCEL', 'CANCELLED'],
  ['INTERPRETING_RESPONSE', 'SPEECH_ERROR', 'ERROR'],

  ['VALIDATING_RESPONSE', 'VALID', 'FILLING_FIELD'],
  ['VALIDATING_RESPONSE', 'INVALID', 'ANNOUNCING_FIELD'],
  ['VALIDATING_RESPONSE', 'CANCEL', 'CANCELLED'],

  ['FILLING_FIELD', 'FILL_OK', 'CONFIRMING_FIELD'],
  ['FILLING_FIELD', 'FILL_FAIL', 'LISTENING'],
  ['FILLING_FIELD', 'CANCEL', 'CANCELLED'],
  ['FILLING_FIELD', 'SPEECH_ERROR', 'ERROR'],

  ['CONFIRMING_FIELD', 'CONFIRM_OK', 'ANNOUNCING_FIELD'],
  ['CONFIRMING_FIELD', 'ALL_FIELDS_DONE', 'REVIEWING_FORM'],
  ['CONFIRMING_FIELD', 'USER_INTERRUPT', 'HANDLING_COMMAND'],
  ['CONFIRMING_FIELD', 'CANCEL', 'CANCELLED'],
  ['CONFIRMING_FIELD', 'SPEECH_ERROR', 'ERROR'],

  // Reached via LISTENING in PATHS below, so COMMAND_DONE resumes to LISTENING.
  ['HANDLING_COMMAND', 'COMMAND_DONE', 'LISTENING'],
  ['HANDLING_COMMAND', 'REANNOUNCE', 'ANNOUNCING_FIELD'],
  ['HANDLING_COMMAND', 'CANCEL', 'CANCELLED'],
  ['HANDLING_COMMAND', 'SPEECH_ERROR', 'ERROR'],

  ['REVIEWING_FORM', 'REVIEW_DONE', 'AWAITING_SUBMISSION_CONFIRMATION'],
  ['REVIEWING_FORM', 'USER_INTERRUPT', 'HANDLING_COMMAND'],
  ['REVIEWING_FORM', 'CANCEL', 'CANCELLED'],
  ['REVIEWING_FORM', 'SPEECH_ERROR', 'ERROR'],

  ['AWAITING_SUBMISSION_CONFIRMATION', 'SUBMIT_CONFIRMED', 'SUBMITTING'],
  ['AWAITING_SUBMISSION_CONFIRMATION', 'SUBMIT_REJECTED', 'REVIEWING_FORM'],
  ['AWAITING_SUBMISSION_CONFIRMATION', 'USER_INTERRUPT', 'HANDLING_COMMAND'],
  ['AWAITING_SUBMISSION_CONFIRMATION', 'CANCEL', 'CANCELLED'],
  ['AWAITING_SUBMISSION_CONFIRMATION', 'SPEECH_ERROR', 'ERROR'],

  ['SUBMITTING', 'SUBMIT_OK', 'COMPLETED'],
  ['SUBMITTING', 'SUBMIT_FAIL', 'REVIEWING_FORM'],
  ['SUBMITTING', 'CAPTCHA_DETECTED', 'REVIEWING_FORM'],
  ['SUBMITTING', 'CANCEL', 'CANCELLED'],
  ['SUBMITTING', 'SPEECH_ERROR', 'ERROR'],

  ['COMPLETED', 'RESTART', 'IDLE'],
  ['CANCELLED', 'RESTART', 'IDLE'],
  ['ERROR', 'RESTART', 'IDLE'],
  ['ERROR', 'CANCEL', 'CANCELLED'],
]

/** Shortest event sequence from IDLE to each state. */
const TO_LISTENING: Event[] = ['START', 'FORM_FOUND', 'ANALYSIS_DONE', 'SPEECH_DONE']
const TO_CONFIRMING: Event[] = [
  ...TO_LISTENING,
  'USER_RESPONSE',
  'INTERPRETATION_DONE',
  'VALID',
  'FILL_OK',
]
const TO_AWAITING: Event[] = [...TO_CONFIRMING, 'ALL_FIELDS_DONE', 'REVIEW_DONE']

const PATHS: Record<State, Event[]> = {
  IDLE: [],
  DETECTING_FORM: ['START'],
  ANALYZING_FORM: ['START', 'FORM_FOUND'],
  ANNOUNCING_FIELD: ['START', 'FORM_FOUND', 'ANALYSIS_DONE'],
  LISTENING: TO_LISTENING,
  INTERPRETING_RESPONSE: [...TO_LISTENING, 'USER_RESPONSE'],
  VALIDATING_RESPONSE: [...TO_LISTENING, 'USER_RESPONSE', 'INTERPRETATION_DONE'],
  FILLING_FIELD: [...TO_LISTENING, 'USER_RESPONSE', 'INTERPRETATION_DONE', 'VALID'],
  CONFIRMING_FIELD: TO_CONFIRMING,
  HANDLING_COMMAND: [...TO_LISTENING, 'USER_INTERRUPT'],
  REVIEWING_FORM: [...TO_CONFIRMING, 'ALL_FIELDS_DONE'],
  AWAITING_SUBMISSION_CONFIRMATION: TO_AWAITING,
  SUBMITTING: [...TO_AWAITING, 'SUBMIT_CONFIRMED'],
  COMPLETED: [...TO_AWAITING, 'SUBMIT_CONFIRMED', 'SUBMIT_OK'],
  CANCELLED: ['START', 'CANCEL'],
  ERROR: ['START', 'SPEECH_ERROR'],
}

function machineAt(state: State): ConversationMachine {
  const m = new ConversationMachine()
  for (const e of PATHS[state]) {
    const r = m.dispatch(e)
    if (!r.ok) throw new Error(`setup failed: ${e} rejected in ${m.state}`)
  }
  expect(m.state).toBe(state)
  return m
}

function run(m: ConversationMachine, events: Event[]) {
  for (const e of events) {
    const r = m.dispatch(e)
    if (!r.ok) throw new Error(`${e} rejected in ${r.from}`)
  }
}

describe('test fixtures', () => {
  it('reach every state from IDLE', () => {
    for (const s of STATES) expect(machineAt(s).state).toBe(s)
  })

  it('list each valid transition once', () => {
    const keys = VALID.map(([f, e]) => `${f}/${e}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('valid transitions', () => {
  it.each(VALID)('%s --%s--> %s', (from, event, to) => {
    const m = machineAt(from)
    expect(m.can(event)).toBe(true)
    expect(m.nextState(event)).toBe(to)

    const result = m.dispatch(event)
    expect(result.ok).toBe(true)
    expect(result.from).toBe(from)
    expect(result.to).toBe(to)
    expect(m.state).toBe(to)
    expect(m.history.at(-1)).toEqual({ from, event, to })
  })
})

describe('invalid transitions', () => {
  const validKeys = new Set(VALID.map(([f, e]) => `${f}/${e}`))
  const invalid: [State, Event][] = STATES.flatMap((s) =>
    EVENTS.filter((e) => !validKeys.has(`${s}/${e}`)).map((e): [State, Event] => [s, e]),
  )

  it('covers every state/event pair exactly once between valid and invalid', () => {
    expect(VALID.length + invalid.length).toBe(STATES.length * EVENTS.length)
  })

  it.each(invalid)('%s ignores %s', (from, event) => {
    const m = machineAt(from)
    const historyBefore = m.history.length

    expect(m.can(event)).toBe(false)
    expect(m.nextState(event)).toBeNull()

    const result = m.dispatch(event)
    expect(result).toEqual({ ok: false, from, to: from, enteringCommand: false })
    expect(m.state).toBe(from) // state is left unchanged
    expect(m.history).toHaveLength(historyBefore) // and nothing is recorded
  })

  it('stays usable after a rejected event', () => {
    const m = machineAt('LISTENING')
    expect(m.dispatch('SUBMIT_OK').ok).toBe(false)
    expect(m.dispatch('USER_RESPONSE')).toMatchObject({ ok: true, to: 'INTERPRETING_RESPONSE' })
  })
})

describe('inspection does not mutate', () => {
  it('can() and nextState() leave state and history alone', () => {
    const m = machineAt('LISTENING')
    const before = m.history.length
    m.can('USER_RESPONSE')
    m.nextState('USER_RESPONSE')
    m.can('SUBMIT_OK')
    m.nextState('SUBMIT_OK')
    expect(m.state).toBe('LISTENING')
    expect(m.history).toHaveLength(before)
  })
})

describe('submission safety', () => {
  it('SUBMITTING is only reachable from AWAITING_SUBMISSION_CONFIRMATION via SUBMIT_CONFIRMED', () => {
    const into = VALID.filter(([, , to]) => to === 'SUBMITTING')
    expect(into).toEqual([['AWAITING_SUBMISSION_CONFIRMATION', 'SUBMIT_CONFIRMED', 'SUBMITTING']])
  })

  it('no event from any other state can reach SUBMITTING', () => {
    for (const s of STATES.filter((x) => x !== 'AWAITING_SUBMISSION_CONFIRMATION')) {
      for (const e of EVENTS) {
        expect(machineAt(s).nextState(e), `${s} + ${e}`).not.toBe('SUBMITTING')
      }
    }
  })

  it('a rejected confirmation goes back to review, not to submission', () => {
    const m = machineAt('AWAITING_SUBMISSION_CONFIRMATION')
    expect(m.dispatch('SUBMIT_REJECTED').to).toBe('REVIEWING_FORM')
  })

  it('a failed submit or CAPTCHA returns to review and needs confirmation again', () => {
    for (const failure of ['SUBMIT_FAIL', 'CAPTCHA_DETECTED'] as const) {
      const m = machineAt('SUBMITTING')
      expect(m.dispatch(failure).to).toBe('REVIEWING_FORM')
      expect(m.can('SUBMIT_CONFIRMED')).toBe(false)
      run(m, ['REVIEW_DONE'])
      expect(m.dispatch('SUBMIT_CONFIRMED').to).toBe('SUBMITTING')
    }
  })
})

describe('cancellation', () => {
  const ACTIVE = STATES.filter((s) => !['IDLE', 'COMPLETED', 'CANCELLED'].includes(s))

  it.each(ACTIVE)('CANCEL is accepted from %s', (state) => {
    expect(machineAt(state).dispatch('CANCEL')).toMatchObject({ ok: true, to: 'CANCELLED' })
  })

  it.each(['IDLE', 'COMPLETED', 'CANCELLED'] as const)('CANCEL is rejected from %s', (state) => {
    expect(machineAt(state).dispatch('CANCEL').ok).toBe(false)
  })
})

describe('HANDLING_COMMAND resume', () => {
  it.each(['LISTENING', 'CONFIRMING_FIELD', 'REVIEWING_FORM', 'AWAITING_SUBMISSION_CONFIRMATION'] as const)(
    'returns to %s after COMMAND_DONE',
    (origin) => {
      const m = machineAt(origin)
      const enter = m.dispatch('USER_INTERRUPT')
      expect(enter).toMatchObject({ ok: true, to: 'HANDLING_COMMAND', enteringCommand: true, resumeTo: origin })
      expect(m.dispatch('COMMAND_DONE')).toMatchObject({ ok: true, to: origin })
    },
  )

  it('REANNOUNCE leaves HANDLING_COMMAND for ANNOUNCING_FIELD regardless of origin', () => {
    const m = machineAt('REVIEWING_FORM')
    m.dispatch('USER_INTERRUPT')
    expect(m.dispatch('REANNOUNCE').to).toBe('ANNOUNCING_FIELD')
  })

  it('falls back to ANNOUNCING_FIELD when the interrupted state cannot be re-entered', () => {
    const m = machineAt('INTERPRETING_RESPONSE')
    const enter = m.dispatch('USER_INTERRUPT')
    expect(enter).toMatchObject({ ok: true, enteringCommand: true, resumeTo: 'ANNOUNCING_FIELD' })
    expect(m.dispatch('COMMAND_DONE').to).toBe('ANNOUNCING_FIELD')
  })

  it('does not reuse a resume target left over from an earlier command', () => {
    const m = machineAt('CONFIRMING_FIELD')
    run(m, ['USER_INTERRUPT', 'COMMAND_DONE']) // this command set resumeTo = CONFIRMING_FIELD
    expect(m.state).toBe('CONFIRMING_FIELD')

    // Same machine, later in the session: reach a state that is not resumable.
    run(m, ['CONFIRM_OK', 'SPEECH_DONE', 'USER_RESPONSE'])
    expect(m.state).toBe('INTERPRETING_RESPONSE')

    const enter = m.dispatch('USER_INTERRUPT')
    expect(enter.resumeTo).toBe('ANNOUNCING_FIELD') // not the stale CONFIRMING_FIELD
    expect(m.dispatch('COMMAND_DONE').to).toBe('ANNOUNCING_FIELD')
  })

  it('only reports enteringCommand for transitions into HANDLING_COMMAND', () => {
    const m = machineAt('LISTENING')
    expect(m.dispatch('USER_INTERRUPT')).toMatchObject({ enteringCommand: true })
    expect(m.dispatch('COMMAND_DONE')).toMatchObject({ enteringCommand: false, resumeTo: undefined })
  })
})

describe('end-to-end flows', () => {
  it('completes a one-field form and can restart', () => {
    const m = new ConversationMachine()
    run(m, [
      'START',
      'FORM_FOUND',
      'ANALYSIS_DONE',
      'SPEECH_DONE',
      'USER_RESPONSE',
      'INTERPRETATION_DONE',
      'VALID',
      'FILL_OK',
      'ALL_FIELDS_DONE',
      'REVIEW_DONE',
      'SUBMIT_CONFIRMED',
      'SUBMIT_OK',
    ])
    expect(m.state).toBe('COMPLETED')
    expect(m.dispatch('RESTART').to).toBe('IDLE')
  })

  it('loops back to the question after an invalid answer', () => {
    const m = machineAt('VALIDATING_RESPONSE')
    run(m, ['INVALID'])
    expect(m.state).toBe('ANNOUNCING_FIELD')
    run(m, ['SPEECH_DONE'])
    expect(m.state).toBe('LISTENING')
  })

  it('returns to listening when filling fails', () => {
    const m = machineAt('FILLING_FIELD')
    expect(m.dispatch('FILL_FAIL').to).toBe('LISTENING')
  })

  it('lets the user barge in while a question is being read', () => {
    const m = machineAt('ANNOUNCING_FIELD')
    expect(m.dispatch('USER_INTERRUPT').to).toBe('LISTENING')
  })

  it('goes back to IDLE when no form is found', () => {
    const m = machineAt('DETECTING_FORM')
    expect(m.dispatch('NO_FORM').to).toBe('IDLE')
  })

  it('recovers from ERROR either by restarting or cancelling', () => {
    expect(machineAt('ERROR').dispatch('RESTART').to).toBe('IDLE')
    expect(machineAt('ERROR').dispatch('CANCEL').to).toBe('CANCELLED')
  })
})

describe('history and reset', () => {
  it('records each accepted transition in order', () => {
    const m = new ConversationMachine()
    run(m, ['START', 'FORM_FOUND'])
    expect(m.history).toEqual([
      { from: 'IDLE', event: 'START', to: 'DETECTING_FORM' },
      { from: 'DETECTING_FORM', event: 'FORM_FOUND', to: 'ANALYZING_FORM' },
    ])
  })

  it('reset() returns to IDLE, clears history and forgets the resume target', () => {
    const m = machineAt('CONFIRMING_FIELD')
    run(m, ['USER_INTERRUPT']) // resumeTo = CONFIRMING_FIELD
    m.reset()
    expect(m.state).toBe('IDLE')
    expect(m.history).toHaveLength(0)

    // After a reset, a fresh command from a non-resumable state uses the default.
    run(m, [...PATHS.INTERPRETING_RESPONSE, 'USER_INTERRUPT', 'COMMAND_DONE'])
    expect(m.state).toBe('ANNOUNCING_FIELD')
  })
})
