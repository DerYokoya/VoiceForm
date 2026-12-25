import { describe, expect, it } from 'vitest'
import { normalizeSpokenEmail, normalizeSpokenPhone } from '../shared/ai/normalize'
import { applySpelling } from './spelling'

describe('spelling', () => {
  it('joins spelled names and emails', () => {
    expect(applySpelling('Spell J-O-H-N.')).toBe('John')
    expect(applySpelling('spell j o h n space d o e')).toBe('John Doe')
    expect(normalizeSpokenEmail(applySpelling('spell d o r y at example dot com'))).toBe('dory@example.com')
  })
  it('leaves other answers alone', () => {
    expect(applySpelling('John')).toBe('John')
  })
})

describe('phone punctuation from speech recognition', () => {
  it.each(['514. 555. 0100.', '514, 555, 0100', '514 dot 555 dash 0100'])('accepts %s', (said) => {
    expect(normalizeSpokenPhone(said)).toBe('5145550100')
  })
})
