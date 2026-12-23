import type { FormField } from './forms'

export type FillValue = string | string[] | boolean

export interface FillResult {
  ok: boolean
  /** Value actually observed in the DOM after filling, if readable. */
  actual?: string
  error?: string
}

/** Set an input/textarea/select value through the native setter so framework listeners see it. */
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function matchOption(field: FormField, spoken: string) {
  const needle = spoken.trim().toLowerCase()
  return (
    field.options.find((o) => o.value.toLowerCase() === needle) ??
    field.options.find((o) => o.label.toLowerCase() === needle) ??
    field.options.find((o) => o.label.toLowerCase().includes(needle) || needle.includes(o.label.toLowerCase()))
  )
}

function groupInputs(field: FormField, kind: 'radio' | 'checkbox'): HTMLInputElement[] {
  const first = field.element
  if (!(first instanceof HTMLInputElement)) return []
  if (!first.name) return [first]
  const root = first.closest('form, fieldset, main, body') ?? document
  return [...root.querySelectorAll<HTMLInputElement>(`input[type="${kind}"][name="${CSS.escape(first.name)}"]`)]
}

function readBack(el: Element): string {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    return el.checked ? (el.value || 'on') : ''
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return el.value
  }
  return ''
}

function samePhoneNumber(actual: string, expected: string): boolean {
  const canonical = (value: string) => {
    const digits = value.replace(/\D/g, '')
    return `${value.trim().startsWith('+') ? '+' : ''}${digits}`
  }
  return canonical(actual) === canonical(expected)
}

function clickIfNeeded(el: HTMLInputElement, shouldBeChecked: boolean): FillResult {
  if (el.checked !== shouldBeChecked) el.click()
  return el.checked === shouldBeChecked
    ? { ok: true, actual: readBack(el) }
    : { ok: false, actual: readBack(el), error: 'click did not change checked state' }
}

/**
 * Fill a field deterministically. Semantic interpretation of `value`
 * (dates, emails, option matching) happens in the AI layer beforehand.
 */
export function fillField(field: FormField, value: FillValue): FillResult {
  const el = field.element
  if (!el || !el.isConnected) return { ok: false, error: 'field element not available' }

  switch (field.kind) {
    case 'text':
    case 'email':
    case 'tel':
    case 'date':
    case 'textarea': {
      if (typeof value !== 'string') return { ok: false, error: 'expected string value' }
      // Strip trailing punctuation that should never be in names or free-text answers
      const cleanValue = (field.kind === 'text' || field.kind === 'textarea')
        ? value.replace(/[.,!?;:"'()<>[\]{}]+$/, '').trim()
        : value
      setNativeValue(el, cleanValue)
      const actual = readBack(el)
      const matches = field.kind === 'tel' ? samePhoneNumber(actual, cleanValue) : actual === cleanValue
      return matches
        ? { ok: true, actual }
        : { ok: false, actual, error: 'value read-back mismatch' }
    }

    case 'select': {
      if (typeof value !== 'string') return { ok: false, error: 'expected string value' }
      const select = el as HTMLSelectElement
      const option =
        [...select.options].find((o) => o.value === value) ??
        matchOption(field, value)
      if (!option) return { ok: false, error: `no option matching "${value}"` }
      setNativeValue(select, option.value)
      const actual = readBack(select)
      return actual === option.value
        ? { ok: true, actual }
        : { ok: false, actual, error: 'value read-back mismatch' }
    }

    case 'radio': {
      if (typeof value !== 'string') return { ok: false, error: 'expected option value' }
      const inputs = groupInputs(field, 'radio')
      const target =
        inputs.find((i) => i.value === value || i.id === value) ??
        inputs.find((i) => optionLabelFor(i).toLowerCase() === value.trim().toLowerCase())
      if (!target) return { ok: false, error: `no radio option matching "${value}"` }
      return clickIfNeeded(target, true)
    }

    case 'checkbox': {
      const inputs = groupInputs(field, 'checkbox')
      if (typeof value === 'boolean') {
        const single = field.element as HTMLInputElement
        return clickIfNeeded(single, value)
      }
      const wanted = Array.isArray(value) ? value : [value]
      // Clear then set: treat the array as the complete desired checked set.
      for (const input of inputs) {
        const label = optionLabelFor(input)
        const shouldCheck = wanted.some(
          (w) => w === input.value || w === input.id || label.toLowerCase() === w.trim().toLowerCase(),
        )
        clickIfNeeded(input, shouldCheck)
      }
      const checked = inputs.filter((i) => i.checked).map((i) => i.value || i.id)
      return { ok: true, actual: checked.join(',') }
    }
  }
}

function optionLabelFor(el: HTMLInputElement): string {
  const wrapping = el.closest('label')
  if (wrapping) {
    const clone = wrapping.cloneNode(true) as HTMLElement
    clone.querySelectorAll('input').forEach((i) => i.remove())
    const text = clone.textContent?.trim()
    if (text) return text
  }
  const forLabel = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
  return forLabel?.textContent?.trim() ?? el.value
}
