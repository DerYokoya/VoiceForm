import { detectForms, type DetectedForm } from '../shared/browser/detect'

console.log('[vffa] content script loaded')

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_FORMS') {
    const forms = detectForms(document)
    console.log('[vffa] detected forms', forms)
    sendResponse(forms)
    return true
  }
})
