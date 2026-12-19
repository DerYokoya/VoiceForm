import { detectForms, resolveField } from '../shared/browser/detect'
import { serializeForm, type FormField } from '../shared/browser/forms'
import { fillField, type FillValue } from '../shared/browser/fill'
import type { SerializableForm } from '../shared/browser/forms'

console.log('[vffa] content script loaded')

type Message =
  | { type: 'GET_FORMS' }
  | { type: 'GET_VALUES' }
  | { type: 'FILL_FIELD'; formId: string; fieldKey: string; value: FillValue }
  | { type: 'SUBMIT_FORM'; formId: string }
  | { type: 'PING' }

function currentValue(field: FormField): string {
  const el = field.element
  if (!el) return ''
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    const root = el.closest('form, fieldset, main, body') ?? document
    if (el.type === 'checkbox' && el.name) {
      return [...root.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`)]
        .filter((i) => i.checked)
        .map((i) => i.value)
        .join(', ')
    }
    return el.checked ? el.value : ''
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return el.value
  }
  return ''
}

chrome.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
  try {
    switch (message.type) {
      case 'PING':
        sendResponse({ ok: true })
        return true
      case 'GET_FORMS': {
        const forms: SerializableForm[] = detectForms(document).map(serializeForm)
        sendResponse(forms)
        return true
      }
      case 'GET_VALUES': {
        // Re-detect so `element` refs are fresh, then read current DOM values.
        const values = detectForms(document).flatMap((form) =>
          form.fields.map((f) => ({ key: f.key, label: f.label, value: currentValue(f) })),
        )
        sendResponse(values)
        return true
      }
      case 'FILL_FIELD': {
        const field = resolveField(message.formId, message.fieldKey)
        if (!field) {
          sendResponse({ ok: false, error: `field not found: ${message.formId}/${message.fieldKey}` })
          return true
        }
        const result = fillField(field, message.value)
        console.log('[vffa] fill', message.fieldKey, message.value, '->', result)
        sendResponse(result)
        return true
      }
      case 'SUBMIT_FORM': {
        const formEl = document.getElementById(message.formId)
        if (!(formEl instanceof HTMLFormElement)) {
          sendResponse({ ok: false, error: `form not found: ${message.formId}` })
          return true
        }
        const button = formEl.querySelector<HTMLButtonElement | HTMLInputElement>(
          'button[type="submit"], input[type="submit"]',
        )
        if (button) button.click()
        else formEl.requestSubmit()
        sendResponse({ ok: true })
        return true
      }
    }
  } catch (error) {
    sendResponse({ ok: false, error: String(error) })
    return true
  }
})
