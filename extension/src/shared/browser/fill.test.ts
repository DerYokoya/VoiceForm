// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { FormField } from './forms'
import { fillField } from './fill'
import { detectForms } from './detect'

/**
 * Fill tests: native value setting, event dispatch, option matching,
 * radio/checkbox groups and read-back verification.
 */

function mount(html: string): FormField {
  document.body.innerHTML = html
  const [form] = detectForms()
  return form.fields[0]
}

describe('fillField — text-like fields', () => {
  it('sets the value and reports read-back', () => {
    const f = mount(`<form><label for="n">Name</label><input id="n" name="n"></form>`)
    const res = fillField(f, 'Jane Doe')
    expect(res).toMatchObject({ ok: true, actual: 'Jane Doe' })
  })

  it('dispatches input and change events so frameworks notice', () => {
    const f = mount(`<form><input id="n" name="n"></form>`)
    const el = f.element as HTMLInputElement
    const seen: string[] = []
    el.addEventListener('input', () => seen.push('input'))
    el.addEventListener('change', () => seen.push('change'))
    fillField(f, 'x')
    expect(seen).toEqual(['input', 'change'])
  })

  it('rejects non-string values for text fields', () => {
    const f = mount(`<form><input id="n" name="n"></form>`)
    expect(fillField(f, ['a', 'b']).ok).toBe(false)
  })
})

describe('fillField — select', () => {
  it('selects by option value', () => {
    const f = mount(`
      <form><label for="c">Country</label>
      <select id="c" name="c"><option value="">Pick</option><option value="CA">Canada</option><option value="US">United States</option></select></form>`)
    expect(fillField(f, 'US')).toMatchObject({ ok: true, actual: 'US' })
  })

  it('matches by label when value is not exact', () => {
    const f = mount(`
      <form><label for="c">Country</label>
      <select id="c" name="c"><option value="">Pick</option><option value="CA">Canada</option></select></form>`)
    expect(fillField(f, 'canada')).toMatchObject({ ok: true, actual: 'CA' })
  })

  it('fails cleanly when nothing matches', () => {
    const f = mount(`
      <form><label for="c">Country</label>
      <select id="c" name="c"><option value="">Pick</option><option value="CA">Canada</option></select></form>`)
    const res = fillField(f, 'Atlantis')
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/no option/)
  })
})

describe('fillField — radio and checkbox groups', () => {
  it('checks the matching radio', () => {
    const f = mount(`
      <form><fieldset><legend>Job</legend>
      <label><input type="radio" name="j" value="employed"> Employed</label>
      <label><input type="radio" name="j" value="unemployed"> Unemployed</label>
      </fieldset></form>`)
    expect(fillField(f, 'unemployed')).toMatchObject({ ok: true })
    const inputs = document.querySelectorAll<HTMLInputElement>('input[type=radio]')
    expect([...inputs].find((i) => i.value === 'unemployed')?.checked).toBe(true)
    expect([...inputs].find((i) => i.value === 'employed')?.checked).toBe(false)
  })

  it('sets checkbox groups to exactly the wanted set', () => {
    const f = mount(`
      <form><fieldset><legend>Interests</legend>
      <label><input type="checkbox" name="i" value="sports"> Sports</label>
      <label><input type="checkbox" name="i" value="music"> Music</label>
      <label><input type="checkbox" name="i" value="travel"> Travel</label>
      </fieldset></form>`)
    const res = fillField(f, ['sports', 'travel'])
    expect(res.ok).toBe(true)
    expect(res.actual).toBe('sports,travel')
    const checked = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
      .filter((i) => i.checked)
      .map((i) => i.value)
    expect(checked.sort()).toEqual(['sports', 'travel'])
  })

  it('clears checkboxes not in the wanted set', () => {
    const f = mount(`
      <form><fieldset><legend>Interests</legend>
      <label><input type="checkbox" name="i" value="sports" checked> Sports</label>
      <label><input type="checkbox" name="i" value="music"> Music</label>
      </fieldset></form>`)
    fillField(f, ['music'])
    const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
    expect(inputs.find((i) => i.value === 'sports')?.checked).toBe(false)
    expect(inputs.find((i) => i.value === 'music')?.checked).toBe(true)
  })
})

describe('fillField — failure modes', () => {
  it('fails when the element is gone', () => {
    const f = mount(`<form><input id="n" name="n"></form>`)
    ;(f.element as HTMLElement).remove()
    expect(fillField(f, 'x').ok).toBe(false)
  })
})
