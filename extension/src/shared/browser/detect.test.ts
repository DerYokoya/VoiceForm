// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { detectForms } from './detect'

/**
 * Detection tests: label extraction fallbacks, required flags, option groups,
 * and exclusions (password/auth/hidden). These mirror the "tricky cases" in
 * demo/form.html plus reliability cases from the spec.
 */

function mount(html: string): HTMLElement {
  document.body.innerHTML = html
  return document.body
}

describe('detectForms — labels and metadata', () => {
  it('extracts label, type, required and options', () => {
    mount(`
      <form id="f">
        <label for="n">Full name</label>
        <input id="n" name="full_name" type="text" required>
        <label for="e">Email</label>
        <input id="e" name="email" type="email">
        <label for="d">Birth date</label>
        <input id="d" name="dob" type="date">
      </form>`)
    const [form] = detectForms()
    expect(form.id).toBe('f')
    const byKey = Object.fromEntries(form.fields.map((f) => [f.key, f]))
    expect(byKey['f:n'].label).toBe('Full name')
    expect(byKey['f:n'].kind).toBe('text')
    expect(byKey['f:n'].required).toBe(true)
    expect(byKey['f:e'].kind).toBe('email')
    expect(byKey['f:d'].kind).toBe('date')
  })

  it('falls back to aria-label, then placeholder, then a generic label', () => {
    mount(`
      <form>
        <input aria-label="Membership ID" required>
        <input placeholder="Nickname (optional)">
        <input name="mystery">
      </form>`)
    const [form] = detectForms()
    const labels = form.fields.map((f) => f.label)
    expect(labels).toContain('Membership ID')
    expect(labels).toContain('Nickname (optional)')
    expect(labels).toContain('mystery') // name fallback
  })

  it('uses fieldset legend for radio/checkbox groups', () => {
    mount(`
      <form>
        <fieldset>
          <legend>Employment status</legend>
          <label><input type="radio" name="job" value="employed"> Employed</label>
          <label><input type="radio" name="job" value="unemployed"> Unemployed</label>
        </fieldset>
      </form>`)
    const [form] = detectForms()
    expect(form.fields).toHaveLength(1)
    const f = form.fields[0]
    expect(f.kind).toBe('radio')
    expect(f.label).toBe('Employment status')
    expect(f.options.map((o) => o.value)).toEqual(['employed', 'unemployed'])
  })

  it('groups checkboxes sharing a name into one multi-option field', () => {
    mount(`
      <form>
        <fieldset>
          <legend>Interests</legend>
          <label><input type="checkbox" name="i" value="sports"> Sports</label>
          <label><input type="checkbox" name="i" value="music"> Music</label>
        </fieldset>
      </form>`)
    const [form] = detectForms()
    expect(form.fields).toHaveLength(1)
    expect(form.fields[0].kind).toBe('checkbox')
    expect(form.fields[0].options).toHaveLength(2)
  })

  it('extracts select options with values and labels', () => {
    mount(`
      <form>
        <label for="c">Country</label>
        <select id="c" name="country" required>
          <option value="">Select…</option>
          <option value="CA">Canada</option>
          <option value="US">United States</option>
        </select>
      </form>`)
    const [form] = detectForms()
    const sel = form.fields[0]
    expect(sel.kind).toBe('select')
    expect(sel.required).toBe(true)
    // The empty-value placeholder option is kept (it has visible text).
    expect(sel.options.map((o) => o.value)).toEqual(['', 'CA', 'US'])
  })

  it('reads aria-describedby as the description', () => {
    mount(`
      <form>
        <label for="x">Code</label>
        <span id="h">As it appears on your ID.</span>
        <input id="x" aria-describedby="h">
      </form>`)
    const [form] = detectForms()
    expect(form.fields[0].description).toBe('As it appears on your ID.')
  })
})

describe('detectForms — exclusions', () => {
  it('skips password, hidden, submit and file inputs', () => {
    mount(`
      <form>
        <input type="password" name="pw">
        <input type="hidden" name="h">
        <input type="submit" value="Go">
        <input type="file" name="f">
        <input type="text" name="ok">
      </form>`)
    const [form] = detectForms()
    expect(form.fields.map((f) => f.name)).toEqual(['ok'])
  })

  it('skips autocomplete credential fields even when type=text', () => {
    mount(`
      <form>
        <input type="text" name="u" autocomplete="username">
        <input type="text" name="p" autocomplete="current-password">
        <input type="text" name="ok">
      </form>`)
    const [form] = detectForms()
    expect(form.fields.map((f) => f.name)).toEqual(['ok'])
  })
})
