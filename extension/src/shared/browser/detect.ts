import type { DetectedForm, FormField } from './forms'

export type { DetectedForm, FormField }

const INPUT_SELECTOR = 'input:not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="button"]), select, textarea'

function toKind(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): FormField['kind'] {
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
  if (el.id) {
    const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
    if (label?.textContent?.trim()) return label.textContent.trim()
  }
  const wrapping = el.closest('label')
  if (wrapping?.textContent?.trim()) return wrapping.textContent.trim()
  return el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? el.getAttribute('name') ?? 'Unlabeled field'
}

function describe(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): FormField {
  const base = {
    element: el,
    label: labelFor(el),
    type: el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase(),
    required: el.required || el.getAttribute('aria-required') === 'true',
    placeholder: el.getAttribute('placeholder') ?? undefined,
    description: el.getAttribute('aria-describedby')
      ? document.getElementById(el.getAttribute('aria-describedby')!)?.textContent?.trim() || undefined
      : undefined,
  }
  if (el instanceof HTMLSelectElement) {
    return { ...base, id: el.name || el.id, kind: 'select', options: [...el.options].map((o) => ({ value: o.value, label: o.text })) }
  }
  const kind = toKind(el)
  if (kind === 'radio' || kind === 'checkbox') {
    const group = el.name ? document.querySelectorAll<HTMLInputElement>(`input[name="${CSS.escape(el.name)}"][type="${kind}"]`) : [el]
    return { ...base, id: el.name || el.id, kind, options: [...group].map((g) => ({ value: g.value, label: g.closest('label')?.textContent?.trim() ?? g.value })) }
  }
  return { ...base, id: el.id || el.name, kind, options: [] }
}

export function detectForms(root: Document | HTMLElement): DetectedForm[] {
  const scope = root instanceof Document ? root : root.ownerDocument ?? document
  const forms = [...root.querySelectorAll('form')].filter((f) => f instanceof HTMLFormElement)
  const targets = forms.length > 0 ? forms : [...root.querySelectorAll('fieldset, [role="form"], main, body')].slice(0, 1)
  return targets.map((container, i) => ({
    id: container.id || `form-${i}`,
    action: container instanceof HTMLFormElement ? container.action || undefined : undefined,
    fields: [...container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(INPUT_SELECTOR)].map(describe),
  }))
}
