import type { FieldOption } from '../browser/forms'

/**
 * Deterministic option matching for select / radio / checkbox fields
 * (spec §6 "Option matching"). Spoken answers like "I'm unemployed",
 * "the United States" or "sports and music" are scored against the real
 * option labels; only confident, unambiguous matches are returned.
 */

export interface OptionMatch {
  /** Matched option values, in the order the user said them. */
  values: string[]
  /** 0..1 confidence of the overall match. */
  confidence: number
  /** True when two options scored equally — caller should clarify. */
  ambiguous: boolean
}

export function normalizeOptionText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(i am|im|i'm)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokens(s: string): Set<string> {
  return new Set(normalizeOptionText(s).split(' ').filter(Boolean))
}

/** Score how well `utterance` matches one option label/value, 0..1. Token-based:
 *  substring checks are unsafe for short values like "ON"/"BC" or words like
 *  "unemployed" containing "employed". */
function scoreOption(utterance: string, option: FieldOption): number {
  const u = normalizeOptionText(utterance)
  const uTok = tokens(utterance)
  if (!u || uTok.size === 0) return 0

  let best = 0
  for (const cand of [option.label, option.value]) {
    const c = normalizeOptionText(cand)
    if (!c) continue
    if (u === c) return 1
    const cTok = new Set(c.split(' ').filter(Boolean))
    if (cTok.size === 0) continue
    let hit = 0
    for (const t of cTok) if (uTok.has(t)) hit++
    if (hit === cTok.size) {
      // Every option token is present ("the United States", "I'm unemployed").
      best = Math.max(best, 0.9)
    } else if (hit > 0 && [...uTok].every((t) => cTok.has(t))) {
      // Utterance is a subset of the option ("states" for "United States").
      best = Math.max(best, 0.8)
    } else {
      best = Math.max(best, (hit / cTok.size) * 0.5)
    }
  }
  return best
}

/** Best single-option match for an utterance. */
export function matchSingleOption(
  utterance: string,
  options: FieldOption[],
): { option: FieldOption | null; confidence: number; ambiguous: boolean } {
  let best: FieldOption | null = null
  let bestScore = 0
  let tie = false
  for (const o of options) {
    const s = scoreOption(utterance, o)
    if (s > bestScore + 1e-9) {
      best = o
      bestScore = s
      tie = false
    } else if (Math.abs(s - bestScore) < 1e-9 && s > 0) {
      tie = true
    }
  }
  return { option: best, confidence: bestScore, ambiguous: tie && bestScore > 0 }
}

/** Split a multi-value utterance: "sports and music", "tech, cooking". */
export function splitOptionUtterance(text: string): string[] {
  return text
    .split(/,|;|\band\b|&|\+/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

const MULTI_THRESHOLD = 0.5

interface CoverageMatch {
  option: FieldOption
  /** Token set of the option label — used to detect subset conflicts. */
  toks: Set<string>
  /** Position of the option's first token in the utterance (for ordering). */
  pos: number
}

function isSubset(a: Set<string>, b: Set<string>): boolean {
  for (const t of a) if (!b.has(t)) return false
  return true
}

/**
 * Coverage pass for multi-select: every option whose label tokens ALL appear
 * in the utterance ("cooking travel music" -> cooking, travel, music). This
 * catches space-separated lists that splitOptionUtterance cannot see.
 */
function coverageMatches(utterance: string, options: FieldOption[]): CoverageMatch[] {
  const seq = normalizeOptionText(utterance).split(' ').filter(Boolean)
  const uTok = new Set(seq)
  const out: CoverageMatch[] = []
  for (const o of options) {
    const label = o.label?.trim() ? o.label : o.value
    const ct = normalizeOptionText(label).split(' ').filter(Boolean)
    if (ct.length === 0) continue
    const cSet = new Set(ct)
    if (![...cSet].every((t) => uTok.has(t))) continue
    out.push({ option: o, toks: cSet, pos: Math.min(...ct.map((t) => seq.indexOf(t))) })
  }
  return out.sort((a, b) => a.pos - b.pos)
}

/**
 * Match an utterance against options. With `multi`, comma/"and"-separated
 * segments are matched independently (checkbox groups); otherwise the whole
 * utterance must match one option.
 */
export function matchOptions(
  utterance: string,
  options: FieldOption[],
  multi = false,
): OptionMatch {
  if (options.length === 0) return { values: [], confidence: 0, ambiguous: false }

  if (!multi) {
    const { option, confidence, ambiguous } = matchSingleOption(utterance, options)
    return { values: option ? [option.value] : [], confidence, ambiguous }
  }

  // Multi: a bare list ("cooking travel music") covers several options at once.
  const covered = coverageMatches(utterance, options)
  if (covered.length >= 2) {
    // Two covered options where one's tokens contain the other's ("Employed"
    // vs "Self-employed") cannot both be intended — ask instead of guessing.
    const ambiguous = covered.some((a, i) =>
      covered.some((b, j) => i < j && (isSubset(a.toks, b.toks) || isSubset(b.toks, a.toks))),
    )
    return { values: covered.map((c) => c.option.value), confidence: 0.9, ambiguous }
  }

  // Multi: try the whole utterance first ("sports" alone), then segments.
  const segments = splitOptionUtterance(utterance)
  const values: string[] = []
  let total = 0
  let count = 0
  let ambiguous = false
  const seen = new Set<string>()

  for (const seg of segments.length > 1 ? segments : [utterance]) {
    const { option, confidence, ambiguous: amb } = matchSingleOption(seg, options)
    if (amb) ambiguous = true
    if (option && confidence >= MULTI_THRESHOLD && !seen.has(option.value)) {
      seen.add(option.value)
      values.push(option.value)
      total += confidence
      count++
    }
  }

  // Fallback: the whole utterance may itself name several options ("sports music").
  if (values.length === 0) {
    const { option, confidence } = matchSingleOption(utterance, options)
    if (option && confidence >= MULTI_THRESHOLD) {
      values.push(option.value)
      total = confidence
      count = 1
    }
  }

  return { values, confidence: count ? total / count : 0, ambiguous }
}
