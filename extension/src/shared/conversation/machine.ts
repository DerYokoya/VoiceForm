/**
 * Conversation state machine (spec §7).
 * Pure and table-driven: no side effects here — the controller dispatches
 * events and reacts to the returned transitions.
 */

export const STATES = [
  'IDLE',
  'DETECTING_FORM',
  'ANALYZING_FORM',
  'ANNOUNCING_FIELD',
  'LISTENING',
  'INTERPRETING_RESPONSE',
  'VALIDATING_RESPONSE',
  'FILLING_FIELD',
  'CONFIRMING_FIELD',
  'HANDLING_COMMAND',
  'REVIEWING_FORM',
  'AWAITING_SUBMISSION_CONFIRMATION',
  'SUBMITTING',
  'COMPLETED',
  'CANCELLED',
  'ERROR',
] as const

export type State = (typeof STATES)[number]

export const EVENTS = [
  'START',
  'FORM_FOUND',
  'NO_FORM',
  'ANALYSIS_DONE',
  'SPEECH_DONE',
  'USER_INTERRUPT',
  'USER_RESPONSE',
  'SPEECH_ERROR',
  'LISTEN_TIMEOUT',
  'INTERPRETATION_DONE',
  'CLARIFY_NEEDED',
  'VALID',
  'INVALID',
  'FILL_OK',
  'FILL_FAIL',
  'CONFIRM_OK',
  'COMMAND_DONE',
  'REVIEW_DONE',
  'SUBMIT_CONFIRMED',
  'SUBMIT_REJECTED',
  'SUBMIT_OK',
  'SUBMIT_FAIL',
  'CAPTCHA_DETECTED',
  'RESTART',
  'CANCEL',
  'ALL_FIELDS_DONE',
  'REANNOUNCE',
] as const

export type Event = (typeof EVENTS)[number]

export interface Transition {
  from: State
  event: Event
  to: State
}

export interface TransitionResult {
  ok: boolean
  from: State
  to: State
  /** True when the transition enters HANDLING_COMMAND (controller should remember context). */
  enteringCommand: boolean
  /** State to return to after COMMAND_DONE. */
  resumeTo?: State
}

/**
 * Events cover the transition causes from spec §7:
 *   user response      -> USER_RESPONSE
 *   interruption       -> USER_INTERRUPT
 *   validation failure -> INVALID / CLARIFY_NEEDED / FILL_FAIL
 *   browser events     -> FORM_FOUND / NO_FORM / SUBMIT_OK / SUBMIT_FAIL / CAPTCHA_DETECTED
 *   speech errors      -> SPEECH_ERROR / LISTEN_TIMEOUT
 *   cancellation       -> CANCEL
 *   submission flow    -> REVIEW_DONE / SUBMIT_CONFIRMED / SUBMIT_REJECTED
 *   commands           -> COMMAND_DONE / REANNOUNCE (from HANDLING_COMMAND)
 *   session end        -> ALL_FIELDS_DONE / RESTART
 * HANDLING_COMMAND returns to whatever state triggered it (stored in `resumeTo`).
 */
const RESUME = '__RESUME__' as const

const TABLE: Partial<Record<State, Partial<Record<Event, State | typeof RESUME>>>> = {
  IDLE: {
    START: 'DETECTING_FORM',
    RESTART: 'IDLE',
  },
  DETECTING_FORM: {
    FORM_FOUND: 'ANALYZING_FORM',
    NO_FORM: 'IDLE',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  ANALYZING_FORM: {
    ANALYSIS_DONE: 'ANNOUNCING_FIELD',
    ALL_FIELDS_DONE: 'REVIEWING_FORM',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  ANNOUNCING_FIELD: {
    SPEECH_DONE: 'LISTENING',
    ALL_FIELDS_DONE: 'REVIEWING_FORM',
    // Barge-in: user starts talking while assistant speaks.
    USER_INTERRUPT: 'LISTENING',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  LISTENING: {
    USER_RESPONSE: 'INTERPRETING_RESPONSE',
    USER_INTERRUPT: 'HANDLING_COMMAND',
    LISTEN_TIMEOUT: 'ANNOUNCING_FIELD',
    SPEECH_ERROR: 'ERROR',
    CANCEL: 'CANCELLED',
  },
  INTERPRETING_RESPONSE: {
    INTERPRETATION_DONE: 'VALIDATING_RESPONSE',
    CLARIFY_NEEDED: 'ANNOUNCING_FIELD',
    USER_INTERRUPT: 'HANDLING_COMMAND',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  VALIDATING_RESPONSE: {
    VALID: 'FILLING_FIELD',
    INVALID: 'ANNOUNCING_FIELD',
    CANCEL: 'CANCELLED',
  },
  FILLING_FIELD: {
    FILL_OK: 'CONFIRMING_FIELD',
    FILL_FAIL: 'LISTENING',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  CONFIRMING_FIELD: {
    CONFIRM_OK: 'ANNOUNCING_FIELD',
    ALL_FIELDS_DONE: 'REVIEWING_FORM',
    USER_INTERRUPT: 'HANDLING_COMMAND',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  HANDLING_COMMAND: {
    // Dynamic: returns to the state that was interrupted.
    COMMAND_DONE: RESUME,
    // Re-announce current field (repeat, go-back, skip-then-advance all land here).
    REANNOUNCE: 'ANNOUNCING_FIELD',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  REVIEWING_FORM: {
    REVIEW_DONE: 'AWAITING_SUBMISSION_CONFIRMATION',
    USER_INTERRUPT: 'HANDLING_COMMAND',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  AWAITING_SUBMISSION_CONFIRMATION: {
    SUBMIT_CONFIRMED: 'SUBMITTING',
    SUBMIT_REJECTED: 'REVIEWING_FORM',
    USER_INTERRUPT: 'HANDLING_COMMAND',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  SUBMITTING: {
    SUBMIT_OK: 'COMPLETED',
    SUBMIT_FAIL: 'REVIEWING_FORM',
    CAPTCHA_DETECTED: 'REVIEWING_FORM',
    CANCEL: 'CANCELLED',
    SPEECH_ERROR: 'ERROR',
  },
  COMPLETED: {
    RESTART: 'IDLE',
  },
  CANCELLED: {
    RESTART: 'IDLE',
  },
  ERROR: {
    RESTART: 'IDLE',
    CANCEL: 'CANCELLED',
  },
}

const RESUMABLE: ReadonlySet<State> = new Set([
  'ANNOUNCING_FIELD',
  'LISTENING',
  'CONFIRMING_FIELD',
  'REVIEWING_FORM',
  'AWAITING_SUBMISSION_CONFIRMATION',
])

export class ConversationMachine {
  private current: State = 'IDLE'
  private resumeTo: State = 'ANNOUNCING_FIELD'
  readonly history: Transition[] = []

  get state(): State {
    return this.current
  }

  can(event: Event): boolean {
    return this.nextState(event) !== null
  }

  /** Resolve an event to a target state without mutating. Null = invalid. */
  nextState(event: Event): State | null {
    const target = TABLE[this.current]?.[event]
    if (target === undefined) return null
    if (target === '__RESUME__') return this.resumeTo
    return target
  }

  /**
   * Dispatch an event. Returns the transition result; `ok:false` for invalid
   * events (state is left unchanged) so callers can log and continue.
   */
  dispatch(event: Event): TransitionResult {
    const from = this.current
    const to = this.nextState(event)
    if (to === null) {
      return { ok: false, from, to: from, enteringCommand: false }
    }

    const enteringCommand = to === 'HANDLING_COMMAND'
    // Resume where we left off if that state can be re-entered safely; otherwise
    // fall back to re-announcing the field. Never keep a stale value from an
    // earlier command.
    if (enteringCommand) this.resumeTo = RESUMABLE.has(from) ? from : 'ANNOUNCING_FIELD'

    this.current = to
    this.history.push({ from, event, to })
    return { ok: true, from, to, enteringCommand, resumeTo: enteringCommand ? this.resumeTo : undefined }
  }

  reset() {
    this.current = 'IDLE'
    this.resumeTo = 'ANNOUNCING_FIELD'
    this.history.length = 0
  }
}
