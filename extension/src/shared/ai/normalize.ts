/**
 * Deterministic normalization of spoken values into the formats the form
 * fields require (spec §6 "Normalization"). Runs on every answer — local or
 * LLM-interpreted — before deterministic validation.
 */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const TEL_RE = /^[+()\-.\s\d]{7,20}$/

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, oh: 0, o: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8,
  ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14,
  fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19,
  twentieth: 20, thirtieth: 30,
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
}

function wordsToNumber(words: string[]): number | null {
  let total = 0
  let current = 0
  let saw = false
  for (const w of words) {
    const n = NUMBER_WORDS[w]
    if (n === undefined) return null
    saw = true
    if (n === 0 && w === 'oh') continue // "oh" only valid inside digit sequences
    if (n >= 20 && n % 10 === 0) current += n
    else current += n
    if (current >= 100) {
      total += current
      current = 0
    }
  }
  if (!saw) return null
  return total + current
}

/** Parse "5", "five", "twenty one", "one thousand nine hundred" style numbers. */
function parseNumber(text: string): number | null {
  const t = text.trim().toLowerCase()
  if (/^\d+$/.test(t)) return parseInt(t, 10)
  if (/^(\d{1,2})(st|nd|rd|th)$/.test(t)) return parseInt(t, 10)
  const parts = t.split(/[\s-]+/).filter(Boolean)
  // "one thousand nine hundred" style: support thousands/hundred simply.
  let total = 0
  let current = 0
  let used = false
  for (const p of parts) {
    if (p === 'hundred') {
      current = (current || 1) * 100
      used = true
      continue
    }
    if (p === 'thousand') {
      total += (current || 1) * 1000
      current = 0
      used = true
      continue
    }
    const n = wordsToNumber([p])
    if (n === null) return null
    current += n
    used = true
  }
  return used ? total + current : null
}

function iso(y: number, m: number, d: number): string | null {
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  const mm = String(m).padStart(2, '0')
  const dd = String(d).padStart(2, '0')
  return `${y}-${mm}-${dd}`
}

/**
 * Parse a spoken or typed date into YYYY-MM-DD. Returns null when the utterance
 * does not contain a complete, unambiguous date (e.g. "the nineteenth" with no
 * month/year) — the caller turns that into a clarifying question.
 */
export function parseSpokenDate(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ')
  if (!t) return null

  // Try the whole utterance first, then peel leading/trailing filler one word
  // at a time so STT artifacts ("May 3rd 2020 o'clock", "03/15/1990 clock",
  // "so march 3rd 1990") still parse. Single-token candidates cover ISO dates.
  const words = t.split(' ')
  for (let lead = 0; lead <= 2; lead++) {
    for (let end = words.length; end >= lead + 1; end--) {
      const cand = words.slice(lead, end).join(' ')
      const r = parseNumericDate(cand) ?? parseMonthNameDate(cand)
      if (r) return r
    }
  }

  return null
}

/** ISO and numeric date formats ("1990-03-03", "03/15/1990", "15-03-1990"). */
function parseNumericDate(t: string): string | null {
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return iso(+m[1], +m[2], +m[3])

  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)
  if (!m) return null
  const a = +m[1]
  const b = +m[2]
  let y = +m[3]
  if (y < 100) y += y < 50 ? 2000 : 1900
  // Ambiguous d/m vs m/d: whichever number is >12 must be the day.
  let month: number
  let day: number
  if (a > 12 && b <= 12) {
    day = a
    month = b
  } else {
    month = a
    day = b
  }
  return iso(y, month, day)
}

/** Parse "May 3rd 2020", "3 May 2020" or "2020 May 3rd" (already lowercased). */
function parseMonthNameDate(t: string): string | null {
  const monthFirst = t.match(/^([a-z]+)\s+(.+?)\s+(\d{4}|[a-z ]+)$/)
  const dayFirst = t.match(/^(.+?)\s+([a-z]+)\s+(\d{4}|[a-z ]+)$/)
  const yearFirst = t.match(/^(\d{4})\s+([a-z]+)\s+(.+)$/)
  for (const pair of [
    monthFirst ? ([monthFirst[2], monthFirst[1], monthFirst[3]] as const) : null,
    dayFirst ? ([dayFirst[1], dayFirst[2], dayFirst[3]] as const) : null,
    yearFirst ? ([yearFirst[3], yearFirst[2], yearFirst[1]] as const) : null,
  ]) {
    if (!pair) continue
    const [dayStr, monStr, yearStr] = pair
    const mon = MONTHS[monStr]
    if (!mon) continue
    const day = parseNumber(dayStr.replace(/\b(?:of|the)\b/g, ' ').trim())
    const year = parseYear(yearStr.replace(/\b(?:of|the)\b/g, ' ').trim())
    if (day !== null && year !== null) return iso(year, mon, day)
  }

  return null
}

/**
 * Parse a year: "1990", "nineteen ninety" -> 1990, "two thousand five" -> 2005.
 */
function parseYear(text: string): number | null {
  const t = text.trim()
  if (/^\d{4}$/.test(t)) return parseInt(t, 10)
  const direct = parseNumber(t)
  if (direct !== null && direct >= 1000 && direct <= 9999) return direct
  // "nineteen ninety" / "twenty twenty": two number words -> century + rest.
  const nums = t.split(/[\s-]+/).map((w) => NUMBER_WORDS[w.replace(/[^a-z]/g, '')])
  if (nums.length === 2 && nums.every((n) => n !== undefined)) {
    const [a, b] = nums as number[]
    if (a >= 10 && a <= 30 && b >= 0 && b <= 99) return a * 100 + b
  }
  return null
}

/** Spoken email: "dory at example dot com" -> "dory@example.com". */
export function normalizeSpokenEmail(text: string): string | null {
  let t = text.trim().toLowerCase()
  if (!t) return null

  // Spoken symbol words -> literal characters, so "john underscore smith at
  // example dot com" and "dory at example.com" both work.
  t = t
    .replace(/\bunderscore\b/g, '_')
    .replace(/\b(?:dash|hyphen)\b/g, '-')
    .replace(/\b(?:dot|period)\b/g, '.')
    .replace(/\s+/g, ' ')
    .trim()

  // Strip lead-ins ("my email is", "it's", ...) so they don't glue onto the
  // local part. The lookahead keeps "email.dory@..." intact.
  let prev = ''
  while (t !== prev) {
    prev = t
    t = t
      .replace(
        /^(?:(?:my|the|an?|his|her|their|your)\s+)?e-?mail(?:\s+address)?\b(?=\s|:|$)\s*[:=-]?\s*(?:(?:is|are)\s+)?/,
        '',
      )
      .replace(/^(?:it'?s|its|this is|i'?m|i am|yeah|yes|so|well|okay|ok)\s+/, '')
      .trim()
  }

  // Separator candidates: a literal @, the word "at", or a stray "a" (STT
  // often hears "at" as "a" — "add a gmail.com" -> add@gmail.com). Each is
  // tried left to right; the first that yields a valid email wins.
  const seps: { index: number; length: number }[] = []
  const atIdx = t.indexOf('@')
  if (atIdx > 0) seps.push({ index: atIdx, length: 1 })
  for (const m of t.matchAll(/\b(?:at|a)\b/g)) {
    if (m.index !== undefined && m.index > 0) seps.push({ index: m.index, length: m[0].length })
  }
  seps.sort((x, y) => x.index - y.index)
  if (seps.length === 0) {
    const squashed = t.replace(/\s+/g, '')
    return EMAIL_RE.test(squashed) ? squashed : null
  }

  for (const sep of seps) {
    const local = t
      .slice(0, sep.index)
      .replace(/[^a-z0-9._\-+'+]/g, '')
    // Take only the leading domain-shaped run so trailing words
    // ("... dot com please") are dropped instead of glued on.
    const domain = t
      .slice(sep.index + sep.length)
      .trim()
      .replace(/\s*\.\s*/g, '.')
      .match(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*/)?.[0]
    if (!local || !domain) continue
    const candidate = `${local}@${domain}`
    if (EMAIL_RE.test(candidate)) return candidate
  }
  return null
}

/** Spoken phone: keep digits and a leading +, drop everything else. */
export function normalizeSpokenPhone(text: string): string | null {
  const tokens = text.toLowerCase().replace(/\b(?:dot|period|dash|hyphen|comma)\b|[()+\-.,;:!?]/g, ' ').split(/\s+/).filter(Boolean)
  let out = ''
  let sawDigit = false
  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) {
      out += tok
      sawDigit = true
      continue
    }
    const wordNum = NUMBER_WORDS[tok.replace(/[^a-z]/g, '')]
    if (wordNum !== undefined && wordNum <= 9) {
      out += String(wordNum)
      sawDigit = true
      continue
    }
    if (tok === 'plus' && !sawDigit && out === '') {
      out += '+'
      continue
    }
    // Any other word ends the digit run.
    if (sawDigit) break
  }
  const digits = out.replace(/\D/g, '')
  if (digits.length < 7) return null
  const plus = text.trim().startsWith('+') || out.startsWith('+')
  const candidate = plus ? `+${digits}` : digits
  return TEL_RE.test(candidate) ? candidate : null
}
