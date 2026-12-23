/**
 * Offscreen document for microphone permission.
 *
 * Chrome extensions can't directly request microphone access from extension pages
 * (side panel, popup, etc.). The workaround is to use an offscreen document with
 * a chrome-extension:// origin that can request the permission via getUserMedia.
 */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'REQUEST_MIC_PERMISSION') {
    requestMicPermission().then(sendResponse)
    return true // Keep message channel open for async response
  }
})

async function requestMicPermission(): Promise<{ success: boolean; error?: string }> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    // Stop the stream immediately - we just needed the permission prompt
    stream.getTracks().forEach((track) => track.stop())
    return { success: true }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}
