/** Permission instructions for the browser hosting the assistant. */
export function microphoneGuidance(userAgent: string): string {
  const settings = /Firefox\//i.test(userAgent)
    ? 'In Firefox, open Settings → Privacy & Security → Permissions → Microphone → Settings.'
    : /Edg\//i.test(userAgent)
      ? 'In Edge, open Settings → Cookies and site permissions → Microphone.'
      : /Chrome\//i.test(userAgent)
        ? 'In Chrome, open Settings → Privacy and security → Site settings → Microphone.'
        : /Safari\//i.test(userAgent)
          ? 'In Safari, open Settings → Websites → Microphone. On Mac, also check System Settings → Privacy & Security → Microphone for Safari.'
          : 'Check your browser and operating system microphone settings.'
  return `Microphone access was denied. ${settings} Allow microphone access for the assistant, then press Resume or Mic to try again. You can also type your answers in the text box below.`
}
