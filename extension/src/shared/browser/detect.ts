import type { DetectedForm, FormField, FieldKind } from './forms'

export type { DetectedForm, FormField, FieldKind }

const SKIP_INPUT_TYPES = new Set([
  'hidden',
  'password',
  'submit',
  'button',
  'reset',
  'file',
  'image',
])

const FIELD_SELECTOR = 'input, select, textarea'

type FillableElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/** Autocomplete tokens that mark authentication/credential fields — never filled. */
const AUTH_AUTOCOMPLETE = /(?:^|\s)(?:current-password|new-password|one-time-code|cc-[a-z-]+|username)(?:\s|$)/
const SECRET_NAME = /passw|cvv|cvc|card.?num|credit.?card|\bssn\b|social.?(security|insurance)/i

function isFillable(el: Element): el is FillableElement {
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return true
  if (!(el instanceof HTMLInputElement) || SKIP_INPUT_TYPES.has(el.type)) return false
  const autocomplete = el.getAttribute('autocomplete') ?? ''
  if (AUTH_AUTOCOMPLETE.test(autocomplete.toLowerCase())) return false
  return !SECRET_NAME.test(`${el.name} ${el.id}`)
}

/** Hidden fields are often spam traps; never ask about or fill what a sighted user cannot see. */
function isHidden(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): boolean {
  if (!(el instanceof HTMLSelectElement) && el.readOnly) return true
  // Styled radios/checkboxes often hide the input itself, so start at the parent for those.
  const styled = el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')
  for (let node: Element | null = styled ? el.parentElement : el; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (node.hasAttribute('hidden') || style.display === 'none' || style.visibility === 'hidden') return true
  }
  return false
}

function toKind(el: FillableElement): FieldKind {
  if (el instanceof HTMLSelectElement) return 'select'
  if (el instanceof HTMLTextAreaElement) return 'textarea'
  if (el.type === 'email') return 'email'
  if (el.type === 'tel') return 'tel'
  if (el.type === 'date') return 'date'
  if (el.type === 'radio') return 'radio'
  if (el.type === 'checkbox') return 'checkbox'
  return 'text'
}

function labelFor(el: HTMLElement): string {
  const labelledBy = el.getAttribute('aria-labelledby')
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .filter(Boolean)
      .join(' ')
    if (text) return text
  }
  if (el.id) {
    const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
    if (label?.textContent?.trim()) return label.textContent.trim()
  }
  const wrapping = el.closest('label')
  if (wrapping) {
    const clone = wrapping.cloneNode(true) as HTMLElement
    clone.querySelectorAll('input, select, textarea').forEach((n) => n.remove())
    const text = clone.textContent?.trim()
    if (text) return text
  }
  return (
    el.getAttribute('aria-label') ??
    el.getAttribute('placeholder') ??
    el.getAttribute('name') ??
    'Unlabeled field'
  )
}

function groupLabelFor(el: HTMLElement): string | undefined {
  const fieldset = el.closest('fieldset')
  const legend = fieldset?.querySelector('legend')
  if (legend?.textContent?.trim()) return legend.textContent.trim()
  if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox') && el.name) {
    // Use the first sibling label's text minus nothing — best effort.
    return undefined
  }
  return undefined
}

function describeElement(el: FillableElement, key: string): FormField {
  const kind = toKind(el)
  const base = {
    key,
    kind,
    label: labelFor(el),
    group: groupLabelFor(el),
    name: el.name || undefined,
    required: el.required || el.getAttribute('aria-required') === 'true',
    placeholder: el.getAttribute('placeholder') ?? undefined,
    description: describedByText(el),
    element: el,
  }

  if (el instanceof HTMLSelectElement) {
    return {
      ...base,
      options: [...el.options]
        .filter((o) => o.value !== '' || o.text.trim() !== '')
        .map((o) => ({ value: o.value, label: o.text.trim() })),
    }
  }

  if (kind === 'radio' || kind === 'checkbox') {
    const group = radioCheckboxGroup(el as HTMLInputElement, kind)
    return {
      ...base,
      label: base.group ?? (group.length > 1 ? el.name.replace(/[_-]+/g, ' ') : base.label),
      required: group.some((g) => g.required),
      options: group.map((g) => ({
        value: g.value || g.id || g.name,
        label: optionLabel(g),
      })),
    }
  }

  return { ...base, options: [] }
}

function describedByText(el: HTMLElement): string | undefined {
  const ids = el.getAttribute('aria-describedby')
  if (!ids) return undefined
  const text = ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim())
    .filter(Boolean)
    .join(' ')
  return text || undefined
}

function optionLabel(el: HTMLInputElement): string {
  const wrapping = el.closest('label')
  if (wrapping) {
    const clone = wrapping.cloneNode(true) as HTMLElement
    clone.querySelectorAll('input').forEach((i) => i.remove())
    const text = clone.textContent?.trim()
    if (text) return text
  }
  const forLabel = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
  if (forLabel?.textContent?.trim()) return forLabel.textContent.trim()
  return el.value || el.name || 'Option'
}

function radioCheckboxGroup(el: HTMLInputElement, kind: 'radio' | 'checkbox'): HTMLInputElement[] {
  if (!el.name) return [el]
  return [
    ...el
      .closest('form, fieldset, main, body')!
      .querySelectorAll<HTMLInputElement>(`input[type="${kind}"][name="${CSS.escape(el.name)}"]`),
  ]
}

/**
 * Detect all supported forms (or a single implicit form region) in `root`.
 * Radio buttons and checkboxes sharing a `name` are grouped into one field.
 */
export function detectForms(root: Document | HTMLElement = document): DetectedForm[] {
  const containers =
    root instanceof Document
      ? [...root.querySelectorAll('form')].filter((f): f is HTMLFormElement => f instanceof HTMLFormElement)
      : []
  const targets: (HTMLFormElement | HTMLElement)[] =
    containers.length > 0
      ? containers
      : [root instanceof Document ? root.body : root].filter(Boolean)

  return targets.map((container, i) => {
    // getAttribute: an input named "id" would shadow form.id
    const formId = container.getAttribute('id') || `form-${i}`
    const elements = [...container.querySelectorAll(FIELD_SELECTOR)].filter(isFillable).filter((el) => !isHidden(el))
    const seenGroups = new Set<string>()
    const fields: FormField[] = []

    elements.forEach((el, idx) => {
      const kind = toKind(el)
      if (kind === 'radio' || kind === 'checkbox') {
        const groupKey = `${kind}:${el.name || `__unnamed_${idx}`}`
        if (seenGroups.has(groupKey)) return
        seenGroups.add(groupKey)
      }
      const key = el.id || el.name || `${kind}-${idx}`
      fields.push(describeElement(el, `${formId}:${key}`))
    })

    return {
      id: formId,
      action: container instanceof HTMLFormElement ? container.action || undefined : undefined,
      fields,
    }
  })
}

/** Find a field by its `key` in the given form (re-detects to survive DOM changes). */
export function resolveField(formId: string, fieldKey: string): FormField | undefined {
  const form = detectForms().find((f) => f.id === formId)
  return form?.fields.find((f) => f.key === fieldKey)
}
