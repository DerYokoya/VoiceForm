import type { SerializableField } from '../browser/forms'
import { matchSingleOption } from './options'
import type { AssistantCommand } from './types'

/**
 * Deterministic command detection (spec §6 "Command interpretation").
 * Runs before any value interpretation: navigation commands are matched on the
 * whole utterance so they never get mistaken for field answers.
 */

const COMMANDS: [RegExp, AssistantCommand][] = [
  [/^(cancel|stop|quit|nevermind|never mind|abort|end (this|the) (session|form))\b/i, 'cancel'],
  [/^(go back|back|previous|last (question|field|answer)|undo|change (my|the) (last|previous) answer)\b(?!\s+to\b)/i, 'go_back'],
  [/^(repeat|say (that|it) again|what was that|pardon|once more|again)\b/i, 'repeat'],
  [/^(what are my options|what are the options|list (my )?options|show (me )?(my )?options|available options)\b/i, 'list_options'],
  [/^(explain|what does (this|it) mean|i don'?t (understand|get) (this|it|the question)|huh|come again)\b/i, 'explain'],
  [/^(skip( this| it| that)?|next question|move on|pass)\b/i, 'skip'],
  [/^next\b/i, 'next'],
]

/** What may follow a command phrase and still leave it a command. */
const COMMAND_TAIL = /^(?:[\s,.!?]+(?:please|that|this|it|the|question|field|one|form|session|again|now|for me|thanks))*[\s,.!?]*$/i

/** Returns the command for an utterance, or null when it is not a command. */
export function detectCommand(text: string): AssistantCommand | null {
  const t = text.trim()
  for (const [re, cmd] of COMMANDS) {
    const match = t.match(re)
    if (match && COMMAND_TAIL.test(t.slice(match[0].length))) return cmd
  }
  return null
}

const GOTO_RE = /^(?:go(?:\s+back)?|jump|take me|switch|move|head|back)\s+(?:to|over to|back to|onto)\s*(.+)$/i
const GOTO_FILLER = /\b(the|field|question|box|input|answer|please|uh|um)\b/g

export interface GotoMatch {
  /** Resolved field key, or null when the target matched no field. */
  key: string | null
  /** What the user asked for, for the clarifying message. */
  target: string
}

/**
 * "go to email", "jump to the province field", "back to date of birth".
 * Returns null when the utterance is not a goto command; returns {key:null}
 * when it is one but no field matches (caller should clarify).
 */
export function detectGotoField(text: string, fields: SerializableField[]): GotoMatch | null {
  const m = text.trim().match(GOTO_RE)
  if (!m) return null
  const target = m[1].replace(GOTO_FILLER, ' ').replace(/\s+/g, ' ').trim()
  if (!target) return null
  const options = fields.map((f) => ({ value: f.key, label: f.label }))
  const { option, confidence, ambiguous } = matchSingleOption(target, options)
  if (option && !ambiguous && confidence >= 0.6) return { key: option.value, target }
  return { key: null, target }
}

/** Leading correction markers: "actually I meant X", "sorry, the other one". */
const CORRECTION_PREFIX = /^(actually|sorry[,\s]+|i mean|i meant|correction|make that|no[,.]? wait|wait[,\s]+no)\b[\s,]*/i

/** Strip leading correction markers (possibly several: "actually I meant X"). */
export function stripCorrectionPrefix(text: string): { text: string; corrected: boolean } {
  let t = text.trim()
  let corrected = false
  for (;;) {
    const m = t.match(CORRECTION_PREFIX)
    if (!m) break
    corrected = true
    t = t.slice(m[0].length).trim()
  }
  return { text: t, corrected }
}

/** Yes/no interpretation for the submission confirmation step. */
export function interpretYesNo(text: string): 'confirm' | 'reject' | 'unclear' {
  const t = text.trim().toLowerCase().replace(/[.,!?]/g, '').replace(/\s+/g, ' ')
  if (/\b(no|nope|not|don'?t|wait|stop|cancel|back|review|change|negative)\b/.test(t)) return 'reject'
  const yes = '(yes|yeah|yep|yup|sure|submit|send|confirm|confirmed|do it|go ahead|correct|affirmative)'
  const filler = '(please|it|the form|now|thanks|thank you)'
  return new RegExp(`^${yes}( (${yes}|${filler}))*$`).test(t) ? 'confirm' : 'unclear'
}
