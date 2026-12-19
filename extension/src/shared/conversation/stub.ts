import type { SerializableField } from '../browser/forms'

/**
 * STUB interpretation layer — replaced by the LLM-backed interpreter in Phase 4.
 * For now: passes the transcript through as the answer value and recognizes
 * a small set of navigation commands so the guided loop is demonstrable.
 */

export type InterpretedIntent = 'answer' | 'command' | 'confirm' | 'reject'

export interface Interpretation {
  intent: InterpretedIntent
  /** Normalized value for 'answer' intent (raw transcript until Phase 4). */
  value?: string
  command?: 'repeat' | 'go_back' | 'skip' | 'next' | 'cancel' | 'list_options' | 'explain'
}

const COMMANDS: [RegExp, NonNullable<Interpretation['command']>][] = [
  [/^(go back|previous|last (question|field)|undo)/i, 'go_back'],
  [/^(repeat|say (that|it) again|what was that|pardon)/i, 'repeat'],
  [/^(skip|skip this|next question|move on)/i, 'skip'],
  [/^(cancel|stop|quit|nevermind|never mind)/i, 'cancel'],
  [/^(what are my options|list options|available options)/i, 'list_options'],
  [/^(explain|what does this mean|i don'?t understand)/i, 'explain'],
]

export function interpretStub(text: string, _field: SerializableField | null): Interpretation {
  const t = text.trim()
  for (const [re, cmd] of COMMANDS) {
    if (re.test(t)) return { intent: 'command', command: cmd }
  }
  return { intent: 'answer', value: t }
}

/** Yes/no interpretation for the submission confirmation step. */
export function interpretConfirmationStub(text: string): 'confirm' | 'reject' | 'unclear' {
  const t = text.trim().toLowerCase()
  if (/^(yes|yeah|yep|sure|submit|send|confirm|do it|go ahead|correct)/.test(t)) return 'confirm'
  if (/^(no|nope|wait|stop|not yet|go back|review)/.test(t)) return 'reject'
  return 'unclear'
}
