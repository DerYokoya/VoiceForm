// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { detectForms } from './browser/detect'
import { interpretYesNo, detectCommand } from './ai/commands'
import { validateAnswer } from './conversation/validate'

beforeAll(() => {
  globalThis.CSS ??= { escape: (s: string) => s } as typeof CSS
})

describe('regressions', () => {
  it('never reads card, secret, hidden or readonly fields', () => {
    document.body.innerHTML = `<form>
      <input name="a" autocomplete="cc-number"><input name="cvv">
      <div style="display:none"><input name="honeypot"></div><input name="ro" readonly>
      <input name="ok"></form>`
    expect(detectForms(document)[0].fields.map((f) => f.name)).toEqual(['ok'])
  })

  it('keeps option text out of a wrapping select label', () => {
    document.body.innerHTML = '<form><label>Country <select><option>Canada</option></select></label></form>'
    expect(detectForms(document)[0].fields[0].label).toBe('Country')
  })

  it('only submits on a clear yes', () => {
    for (const t of ['yes', 'Yes, submit it please.', 'go ahead']) expect(interpretYesNo(t)).toBe('confirm')
    for (const t of ['correction my email is wrong', 'sure, no wait', 'yesterday', "don't send"])
      expect(interpretYesNo(t)).not.toBe('confirm')
  })

  it('does not mistake answers for commands', () => {
    for (const t of ['Back Bay', 'Stop Street 12', 'Pass Christian']) expect(detectCommand(t)).toBeNull()
    expect(detectCommand('skip this question please')).toBe('skip')
  })

  it('rejects impossible dates', () => {
    const field = { key: 'd', kind: 'date' as const, label: 'Date', required: true, options: [] }
    expect(validateAnswer(field, '2006-02-31').ok).toBe(false)
  })
})
