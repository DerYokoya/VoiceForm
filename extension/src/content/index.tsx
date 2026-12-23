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
  | { type: 'REQUEST_MIC_PERMISSION' }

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
    if (el.type === 'radio' && el.name) {
      const picked = root.querySelector<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`)
      return picked?.value ?? ''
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
        const forms = [...document.querySelectorAll('form')]
        const formEl = forms.find((f, i) => (f.getAttribute('id') || `form-${i}`) === message.formId)
        if (!formEl) {
          sendResponse({ ok: false, error: 'This page has no submit action I can use. Please submit it yourself.' })
          return true
        }
        if (!formEl.noValidate && !formEl.checkValidity()) {
          sendResponse({ ok: false, error: 'The page rejected one or more values.' })
          return true
        }
        const button = formEl.querySelector<HTMLButtonElement | HTMLInputElement>(
          'button[type="submit"], button:not([type]), input[type="submit"], input[type="image"]',
        )
        if (button) button.click()
        else formEl.requestSubmit()
        sendResponse({ ok: true })
        return true
      }
      case 'REQUEST_MIC_PERMISSION': {
        // Content scripts run in the page context, so they can request mic access normally
        navigator.mediaDevices
          .getUserMedia({ audio: true })
          .then((stream) => {
            stream.getTracks().forEach((track) => track.stop())
            sendResponse({ success: true })
          })
          .catch((error) => sendResponse({ success: false, error: String(error) }))
        return true // Keep message channel open for async response
      }
    }
  } catch (error) {
    sendResponse({ ok: false, error: String(error) })
    return true
  }
})
