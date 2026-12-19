import { detectForms, resolveField } from '../shared/browser/detect'
import { serializeForm } from '../shared/browser/forms'
import { fillField, type FillValue } from '../shared/browser/fill'
import type { SerializableForm } from '../shared/browser/forms'

console.log('[vffa] content script loaded')

type Message =
  | { type: 'GET_FORMS' }
  | { type: 'FILL_FIELD'; formId: string; fieldKey: string; value: FillValue }
  | { type: 'PING' }

chrome.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
  try {
    switch (message.type) {
      case 'PING':
        sendResponse({ ok: true })
        return true
      case 'GET_FORMS': {
        const forms: SerializableForm[] = detectForms(document).map(serializeForm)
        console.log('[vffa] detected forms', forms)
        sendResponse(forms)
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
    }
  } catch (error) {
    sendResponse({ ok: false, error: String(error) })
    return true
  }
})
