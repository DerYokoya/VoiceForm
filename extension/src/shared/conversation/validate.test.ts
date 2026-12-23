import { describe, expect, it } from 'vitest'
import type { SerializableField } from '../browser/forms'
import { checkAnswers, validateAnswer } from './validate'

function field(partial: Partial<SerializableField> & { key: string }): SerializableField {
  return { kind: 'text', label: partial.key, required: false, options: [], ...partial }
}

const NAME = field({ key: 'f:name', label: 'Full name', kind: 'text', required: true })
const NICK = field({ key: 'f:nick', label: 'Nickname', kind: 'text' })
const EMAIL = field({ key: 'f:email', label: 'Email', kind: 'email', required: true })
const FIELDS = [NAME, NICK, EMAIL]

describe('validateAnswer', () => {
  it('checks deterministic shapes', () => {
    expect(validateAnswer(EMAIL, 'a@b.com').ok).toBe(true)
    expect(validateAnswer(EMAIL, 'nope').ok).toBe(false)
    expect(validateAnswer(field({ key: 'd', kind: 'date' }), '1990-03-03').ok).toBe(true)
    expect(validateAnswer(field({ key: 'd', kind: 'date' }), 'March 3').ok).toBe(false)
  })
})

describe('checkAnswers (pre-submission)', () => {
  it('passes when all required fields have valid values', () => {
    const issues = checkAnswers(FIELDS, [
      { key: 'f:name', label: 'Full name', value: 'Jane Doe' },
      { key: 'f:nick', label: 'Nickname', value: '' },
      { key: 'f:email', label: 'Email', value: 'jane@example.com' },
    ])
    expect(issues).toEqual([])
  })

  it('flags a required field with no answer', () => {
    const issues = checkAnswers(FIELDS, [
      { key: 'f:name', label: 'Full name', value: 'Jane Doe' },
      { key: 'f:email', label: 'Email', value: '' },
    ])
    expect(issues).toEqual([{ key: 'f:email', label: 'Email', reason: 'is required but has no answer' }])
  })

  it('flags an invalid value read back from the DOM', () => {
    const issues = checkAnswers(FIELDS, [
      { key: 'f:name', label: 'Full name', value: 'Jane Doe' },
      { key: 'f:email', label: 'Email', value: 'not-an-email' },
    ])
    expect(issues).toHaveLength(1)
    expect(issues[0].key).toBe('f:email')
    expect(issues[0].reason).toMatch(/email/)
  })

  it('ignores empty optional fields', () => {
    const issues = checkAnswers(FIELDS, [
      { key: 'f:name', label: 'Full name', value: 'Jane' },
      { key: 'f:nick', label: 'Nickname', value: '' },
      { key: 'f:email', label: 'Email', value: 'j@x.io' },
    ])
    expect(issues).toEqual([])
  })

  it('strips trailing punctuation from text fields', () => {
    const issues = checkAnswers(FIELDS, [
      { key: 'f:name', label: 'Full name', value: 'John Smith.' },
      { key: 'f:nick', label: 'Nickname', value: 'Johnny!' },
      { key: 'f:email', label: 'Email', value: 'j@x.io' },
    ])
    expect(issues).toEqual([])
  })
})
