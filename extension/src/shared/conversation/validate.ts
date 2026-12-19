import type { SerializableField } from '../browser/forms'

export interface ValidationResult {
  ok: boolean
  /** Human-readable reason when ok is false. */
  reason?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TEL_RE = /^[+()\-.\s\d]{7,20}$/

/**
 * Deterministic validation (spec §8.2). Runs before any fill attempt.
 * Semantic normalization is the AI layer's job; this only checks shape.
 */
export function validateAnswer(field: SerializableField, raw: string): ValidationResult {
  const value = raw.trim()
  if (!value) return { ok: false, reason: 'empty answer' }

  switch (field.kind) {
    case 'email':
      return EMAIL_RE.test(value)
        ? { ok: true }
        : { ok: false, reason: 'that does not look like a valid email address' }
    case 'date':
      if (!DATE_RE.test(value)) return { ok: false, reason: 'date must be YYYY-MM-DD' }
      return !Number.isNaN(Date.parse(value)) ? { ok: true } : { ok: false, reason: 'invalid date' }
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
