import type { SerializableField } from '../browser/forms'

export interface ValidationResult {
  ok: boolean
  /** Human-readable reason when ok is false. */
  reason?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TEL_RE = /^[+()\-.\s\d]{7,20}$/

/** Remove sentence punctuation added by speech recognition from free-text fields. */
export function normalizeFreeText(value: string): string {
  return value.trim().replace(/[.,!?;:"'()<>[\]{}]+$/, '').trim()
}

export function isRealDate(iso: string): boolean {
  const time = Date.parse(iso)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(iso)
}

/**
 * Deterministic validation (spec §8.2). Runs before any fill attempt.
 * Semantic normalization is the AI layer's job; this only checks shape.
 */
export function validateAnswer(field: SerializableField, raw: string): ValidationResult {
  let value = raw.trim()
  // Strip trailing punctuation that should never be in names or free-text answers
  if (field.kind === 'text' || field.kind === 'textarea') {
    value = normalizeFreeText(value)
  }
  if (!value) return { ok: false, reason: 'empty answer' }

  switch (field.kind) {
    case 'email':
      return EMAIL_RE.test(value)
        ? { ok: true }
        : { ok: false, reason: 'that does not look like a valid email address' }
    case 'date':
      if (!DATE_RE.test(value)) return { ok: false, reason: 'date must be YYYY-MM-DD' }
      return isRealDate(value) ? { ok: true } : { ok: false, reason: 'invalid date' }
    case 'tel':
      return TEL_RE.test(value) ? { ok: true } : { ok: false, reason: 'that does not look like a phone number' }
    case 'select':
    case 'radio':
      return field.options.some(
        (o) => o.value.toLowerCase() === value.toLowerCase() || o.label.toLowerCase() === value.toLowerCase(),
      )
        ? { ok: true }
        : { ok: false, reason: `"${value}" is not one of the available options` }
    case 'checkbox':
      return { ok: true } // option matching happens in fillField
    default:
      return { ok: true }
  }
}

export interface AnswerIssue {
  key: string
  label: string
  reason: string
}

export interface ReadBackValue {
  key: string
  label: string
  value: string
}

/** Resume only fields with a nonempty, valid value already on the page. */
export function existingValidKeys(fields: readonly SerializableField[], values: ReadBackValue[]): string[] {
  const byKey = new Map(values.map((value) => [value.key, value]))
  return fields.filter((field) => {
    const value = byKey.get(field.key)
    if (!value || !value.value.trim()) return false
    if ((field.kind === 'text' || field.kind === 'textarea') && !normalizeFreeText(value.value)) return false
    return checkAnswers([field], [value]).length === 0
  }).map((field) => field.key)
}

/**
 * Pre-submission check (spec §6): re-validate every read-back DOM value
 * against its field. Required fields must be non-empty; non-empty values must
 * still pass deterministic validation. Skipped optional fields are fine.
 */
export function checkAnswers(fields: readonly SerializableField[], values: ReadBackValue[]): AnswerIssue[] {
  const byKey = new Map(values.map((v) => [v.key, v.value]))
  const issues: AnswerIssue[] = []
  for (const field of fields) {
    let raw = (byKey.get(field.key) ?? '').trim()
    // Strip trailing punctuation that should never be in names or free-text answers
    if (field.kind === 'text' || field.kind === 'textarea') {
      raw = normalizeFreeText(raw)
    }
    if (!raw) {
      if (field.required) {
        issues.push({ key: field.key, label: field.label, reason: 'is required but has no answer' })
      }
      continue
    }
    const result = validateAnswer(field, raw)
    if (!result.ok) {
      issues.push({ key: field.key, label: field.label, reason: result.reason ?? 'invalid value' })
    }
  }
  return issues
}
