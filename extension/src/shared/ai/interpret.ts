import type { SerializableField } from '../browser/forms'
import { isRealDate, validateAnswer } from '../conversation/validate'
import { detectCommand, detectGotoField, stripCorrectionPrefix } from './commands'
import {
  EMAIL_RE,
  TEL_RE,
  normalizeSpokenEmail,
  normalizeSpokenPhone,
  parseSpokenDate,
} from './normalize'
import { matchOptions, matchSingleOption } from './options'
import { clientFromEnv } from './llm'
import type {
  AdditionalFieldAnswer,
  Interpretation,
  InterpretOptions,
  InterpretRequest,
  LlmClient,
} from './types'
import { CONFIDENCE_THRESHOLD } from './types'

/**
 * Interpretation orchestrator (spec §6).
 *
 * Order of operations for every utterance:
 *   1. LLM path (when a client is configured): strict JSON schema in, then the
 *      SAME deterministic post-processing as the local path.
 *   2. Local deterministic interpreter — used when no LLM is configured and as
 *      the fallback when the model call fails. It implements command
 *      detection, correction prefixes, spoken-value normalization and option
 *      matching without any network.
 *
 * Post-processing guarantees: values are normalized to the field's required
 * format, option fields only ever receive real option values, low confidence
 * always becomes needsClarification (never a silent guess), and
 * additionalFields are validated against their target field before being kept.
 */

function base(intent: Interpretation['intent'], confidence: number): Interpretation {
  return {
    intent,
    value: null,
    confidence,
    needsClarification: confidence < CONFIDENCE_THRESHOLD,
  }
}

function clarify(reason: string): Interpretation {
  return {
    intent: 'unknown',
    value: null,
    confidence: 0,
    needsClarification: true,
    clarification: reason,
  }
}

/** Strip leading fillers and self-introductions from free-text answers. */
function cleanFreeText(text: string): string {
  let t = text.trim()
  let prev = ''
  while (t !== prev) {
    prev = t
    t = t
      .replace(/^(um+|uh+|erm+|ah+|so|well|like|okay|ok)[,.\s]+/i, '')
      .replace(/^(my name is|i am|i'm|its|it's|this is)\s+/i, '')
      .trim()
  }
  // Strip trailing punctuation that should never be in names or free-text answers
  t = t.replace(/[.,!?;:"'()<>[\]{}]+$/, '').trim()
  return t
}

function explainField(field: SerializableField): string {
  const opts = field.options.length ? ` Valid choices: ${field.options.map((o) => o.label).join(', ')}.` : ''
  const desc = field.description ? ` ${field.description}` : ''
  return `This question asks for your ${field.label.toLowerCase()}.${desc}${opts} Please answer in your own words or pick one of the choices.`
}

/** Normalize a raw value into the format `field` requires. Null = cannot normalize. */
export function normalizeForField(raw: string, field: SerializableField): { value?: string; values?: string[] } | null {
  const text = raw.trim()
  if (!text) return null
  switch (field.kind) {
    case 'email': {
      const email = normalizeSpokenEmail(text)
      return email && EMAIL_RE.test(email) ? { value: email } : null
    }
    case 'tel': {
      const phone = normalizeSpokenPhone(text) ?? (TEL_RE.test(text) ? text : null)
      return phone ? { value: phone } : null
    }
    case 'date': {
      if (/^\d{4}-\d{2}-\d{2}$/.test(text) && isRealDate(text)) return { value: text }
      const parsed = parseSpokenDate(text)
      return parsed && isRealDate(parsed) ? { value: parsed } : null
    }
    case 'select':
    case 'radio': {
      const m = matchOptions(text, field.options, false)
      return m.values.length === 1 && !m.ambiguous ? { value: m.values[0] } : null
    }
    case 'checkbox': {
      if (field.options.length === 1 && /^(yes|yeah|yep|i agree|i accept|check it)[.!]?$/i.test(text)) {
        return { values: [field.options[0].value] }
      }
      const m = matchOptions(text, field.options, true)
      return m.values.length > 0 && !m.ambiguous ? { values: m.values } : null
    }
    default:
      return { value: cleanFreeText(text) }
  }
}

/**
 * Deterministic command matching, shared by the local interpreter and the
 * pre-LLM check in interpretUtterance. Returns null when `text` is not a
 * command or a goto target.
 */
function matchCommand(
  text: string,
  field: SerializableField,
  fields: SerializableField[],
): Interpretation | null {
  const command = detectCommand(text)
  if (command) {
    const interp = base('command', 0.95)
    interp.command = command
    if (command === 'explain') {
      interp.explanation = explainField(field)
      interp.needsClarification = false
    }
    return interp
  }

  // "go to email" / "jump to the province field": jump the cursor to a named
  // field instead of answering the current one.
  const goto = detectGotoField(text, fields)
  if (goto) {
    if (goto.key) {
      const interp = base('command', 0.95)
      interp.command = 'goto'
      interp.commandTarget = goto.key
      interp.needsClarification = false
      return interp
    }
    return clarify(
      `I couldn't find a field called "${goto.target}". The fields are: ${fields.map((f) => f.label).join(', ')}.`,
    )
  }
  return null
}

/** Deterministic local interpreter — no network, no guessing. */
export function interpretLocally(
  utterance: string,
  field: SerializableField,
  fields: SerializableField[] = [field],
): Interpretation {
  const raw = utterance.trim()
  if (!raw) return clarify('I did not hear anything. Could you say that again?')

  // Correction prefix: "actually I meant X" — interpret the remainder as the answer.
  const { text, corrected } = stripCorrectionPrefix(raw)
  if (!text) return clarify('What would you like to change it to?')

  const command = matchCommand(text, field, fields)
  if (command) return command

  const normalized = normalizeForField(text, field)
  if (!normalized) {
    // A correction that does not fit this field keeps its intent so the
    // controller can retry it against the previously answered field.
    const reason =
      field.kind === 'email'
        ? 'I could not make out an email address. Please say it like "name at example dot com".'
        : field.kind === 'tel'
          ? 'I could not make out a phone number. Please say the digits.'
          : field.kind === 'date'
            ? 'I need a full date — the day, month and year. For example "March third nineteen ninety".'
            : field.kind === 'select' || field.kind === 'radio' || field.kind === 'checkbox'
              ? `I did not catch which option you meant. The choices are: ${field.options.map((o) => o.label).join(', ')}.`
              : `Sorry, I did not understand that for ${field.label}. Could you say it another way?`
    const c = clarify(reason)
    if (corrected) c.intent = 'correction'
    return c
  }

  const interp = base(corrected ? 'correction' : 'answer', field.kind === 'text' || field.kind === 'textarea' ? 0.8 : 0.9)
  if (normalized.values) {
    interp.values = normalized.values
    interp.value = normalized.values.join(', ')
  } else {
    interp.value = normalized.value ?? null
  }

  // Multi-field extraction: only for option-backed fields, matched
  // deterministically — never invent data for free-text fields.
  const extras = extractAdditionalFields(text, field, fields)
  if (extras.length) interp.additionalFields = extras

  return interp
}

/**
 * Scan comma/"and"-separated segments of the utterance for answers belonging
 * to OTHER option-backed fields (e.g. "Montreal, Quebec, Canada" -> province,
 * country). A segment only counts when it confidently matches that field's
 * options, so nothing is invented.
 */
export function extractAdditionalFields(
  utterance: string,
  current: SerializableField,
  fields: SerializableField[],
): AdditionalFieldAnswer[] {
  const segments = utterance
    .split(/,|;/)
    .flatMap((s) => s.split(/\band\b/i))
    .map((s) => s.trim())
    .filter(Boolean)
  if (segments.length < 2) return []

  const extras: AdditionalFieldAnswer[] = []
  const used = new Set<number>()
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (f.key === current.key || f.options.length === 0) continue
    for (let s = 0; s < segments.length; s++) {
      if (used.has(s)) continue
      const m = matchOptions(segments[s], f.options, f.kind === 'checkbox')
      const confident = f.kind === 'checkbox' ? m.values.length > 0 : m.values.length === 1
      if (confident && m.confidence >= CONFIDENCE_THRESHOLD && !m.ambiguous) {
        extras.push({ key: f.key, value: m.values.join(',') })
        used.add(s)
        break
      }
    }
  }
  return extras
}

/** Sanitize + post-process a raw Interpretation (from the LLM or a fake). */
export function postProcess(
  raw: Partial<Interpretation>,
  field: SerializableField,
  fields: SerializableField[],
): Interpretation {
  const intent =
    raw.intent === 'answer' || raw.intent === 'correction' || raw.intent === 'command' || raw.intent === 'unknown'
      ? raw.intent
      : 'unknown'
  const confidence = Math.min(1, Math.max(0, typeof raw.confidence === 'number' ? raw.confidence : 0))

  const interp: Interpretation = {
    intent,
    value: typeof raw.value === 'string' ? raw.value : null,
    confidence,
    needsClarification: raw.needsClarification === true || confidence < CONFIDENCE_THRESHOLD,
    command: raw.command ?? undefined,
    commandTarget: typeof raw.commandTarget === 'string' ? raw.commandTarget : undefined,
    clarification: typeof raw.clarification === 'string' ? raw.clarification : undefined,
    explanation: typeof raw.explanation === 'string' ? raw.explanation : undefined,
  }

  // A 'goto' target may arrive as a label ("phone number") rather than a key;
  // resolve it against the field list so the caller can look it up directly.
  if (interp.command === 'goto' && interp.commandTarget && !fields.some((f) => f.key === interp.commandTarget)) {
    const m = matchSingleOption(
      interp.commandTarget,
      fields.map((f) => ({ value: f.key, label: f.label })),
    )
    if (m.option && !m.ambiguous && m.confidence >= CONFIDENCE_THRESHOLD) {
      interp.commandTarget = m.option.value
    }
  }

  if (intent === 'command') {
    interp.needsClarification = false
    return interp
  }
  if (intent === 'unknown' || !interp.value) {
    if (!interp.clarification) interp.clarification = `Sorry, I did not understand that for ${field.label}. Could you say it another way?`
    interp.needsClarification = true
    return interp
  }

  // Deterministic normalization + validation on the model's value.
  const normalized = normalizeForField(interp.value, field)
  if (!normalized) {
    interp.value = null
    interp.needsClarification = true
    interp.clarification ??= `I could not use "${interp.value}" for ${field.label}. Could you say it differently?`
    return interp
  }
  if (normalized.values) {
    interp.values = normalized.values
    interp.value = normalized.values.join(', ')
  } else {
    interp.value = normalized.value ?? null
  }

  // Keep only additional fields that survive deterministic validation.
  if (Array.isArray(raw.additionalFields)) {
    const extras: AdditionalFieldAnswer[] = []
    for (const extra of raw.additionalFields) {
      const target = fields.find((f) => f.key === extra?.key)
      if (!target || target.key === field.key || typeof extra.value !== 'string') continue
      const check = validateAnswer(target, extra.value)
      if (check.ok) extras.push({ key: target.key, value: extra.value })
    }
    if (extras.length) interp.additionalFields = extras
  }

  return interp
}

/** Interpret one utterance: LLM when configured, deterministic local fallback otherwise. */
export async function interpretUtterance(
  utterance: string,
  field: SerializableField,
  opts: InterpretOptions = {},
): Promise<Interpretation> {
  const fields = opts.fields ?? [field]
  const req: InterpretRequest = { utterance, field, fields }

  // Commands are deterministic and must never depend on the network: detect
  // them before the LLM call. This also covers 'goto', which the endpoint
  // schema cannot express.
  const { text } = stripCorrectionPrefix(utterance.trim())
  if (text) {
    const cmd = matchCommand(text, field, fields)
    if (cmd) return cmd
  }

  const client = opts.client === undefined ? defaultClient() : opts.client
  if (client) {
    try {
      const raw = await client(req)
      const result = postProcess(raw, field, fields)
      opts.onSource?.('llm')
      return result
    } catch (e) {
      console.warn('[vffa] LLM interpretation failed, using local interpreter:', e)
      opts.onSource?.('fallback')
    }
  } else opts.onSource?.('local')
  return interpretLocally(utterance, field, fields)
}

let cachedClient: LlmClient | null | undefined

/** Lazily build the HTTP client from VITE_INTERPRET_ENDPOINT (see llm.ts). */
function defaultClient(): LlmClient | null {
  if (cachedClient === undefined) cachedClient = clientFromEnv()
  return cachedClient
}
