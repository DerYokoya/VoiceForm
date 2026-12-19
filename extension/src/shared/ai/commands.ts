import type { AssistantCommand } from './types'

/**
 * Deterministic command detection (spec §6 "Command interpretation").
 * Runs before any value interpretation: navigation commands are matched on the
 * whole utterance so they never get mistaken for field answers.
 */

const COMMANDS: [RegExp, AssistantCommand][] = [
  [/^(cancel|stop|quit|nevermind|never mind|abort|end (this|the) (session|form))\b/i, 'cancel'],
  [/^(go back|back|previous|last (question|field|answer)|undo|change (my|the) (last|previous) answer)\b/i, 'go_back'],
  [/^(repeat|say (that|it) again|what was that|pardon|once more|again)\b/i, 'repeat'],
  [/^(what are my options|what are the options|list (my )?options|show (me )?(my )?options|available options)\b/i, 'list_options'],
  [/^(explain|what does (this|it) mean|i don'?t (understand|get) (this|it|the question)|huh|come again)\b/i, 'explain'],
  [/^(skip( this| it| that)?|next question|move on|pass)\b/i, 'skip'],
  [/^next\b/i, 'next'],
]

/** Returns the command for an utterance, or null when it is not a command. */
export function detectCommand(text: string): AssistantCommand | null {
  const t = text.trim()
  for (const [re, cmd] of COMMANDS) {
    if (re.test(t)) return cmd
  }
  return null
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
  const t = text.trim().toLowerCase()
  if (/^(yes|yeah|yep|yup|sure|submit|send|confirm|do it|go ahead|correct|affirmative)/.test(t)) return 'confirm'
  if (/^(no|nope|wait|stop|not yet|go back|review|negative|cancel)/.test(t)) return 'reject'
  return 'unclear'
}
