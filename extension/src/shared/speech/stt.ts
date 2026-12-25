/**
 * Speech-to-text wrapper around the Web Speech API.
 *
 * Constructor: the standard `SpeechRecognition` (Firefox 160+, current Chromium) or
 * the prefixed `webkitSpeechRecognition` (older Chromium, Safari). Where neither
 * exists (e.g. Firefox for Android) the state is `unsupported` and the caller
 * should offer typed input instead.
 *
 * Exposes explicit states so the UI never has to guess what the mic is doing.
 */

export type SttState =
  | 'unsupported'
  | 'idle'
  | 'listening'
  | 'processing'
  | 'permission-denied'
  /** The browser's recognition service is off or unavailable (not a microphone problem). */
  | 'service-blocked'
  | 'error'

// Minimal Web Speech API typings (lib.dom lacks SpeechRecognition).
interface SpeechRecognitionAlternative {
  transcript: string
  confidence: number
}
interface SpeechRecognitionResultItem {
  isFinal: boolean
  0: SpeechRecognitionAlternative
  length: number
  [i: number]: SpeechRecognitionAlternative
}
interface SpeechRecognitionResultList {
  length: number
  [i: number]: SpeechRecognitionResultItem
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: SpeechRecognitionResultList
}
interface SpeechRecognitionErrorEventLike {
  error: string
}
interface SpeechRecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives: number
  onstart: (() => void) | null
  onspeechend: (() => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

export interface SttCallbacks {
  /** Called before the mic is opened, so another recogniser can release it. */
  onBeforeStart?: () => void
  onStateChange?: (state: SttState, detail?: string) => void
  /** Called with accumulated final transcript when recognition ends a phrase. */
  onTranscript?: (text: string) => void
  /** Live partial transcript while listening. */
  onInterim?: (text: string) => void
}

// Share the permission prompt between the answer and voice-control recognisers.
let directMicPermission: Promise<boolean> | null = null
function requestDirectMicrophone(): Promise<boolean> {
  if (!directMicPermission) {
    directMicPermission = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((track) => track.stop())
        return true
      } catch { return false }
    })()
    void directMicPermission.then((granted) => {
      if (!granted) directMicPermission = null // allow a later retry
    })
  }
  return directMicPermission
}

function usesOffscreenPermission(): boolean {
  return typeof chrome !== 'undefined' &&
    chrome.runtime?.getManifest?.().permissions?.includes('offscreen') === true
}

export class SpeechInput {
  readonly supported: boolean
  private rec: SpeechRecognitionLike | null = null
  private callbacks: SttCallbacks
  private finalTranscript = ''
  private wantListening = false
  private micGranted = false

  constructor(callbacks: SttCallbacks = {}) {
    this.callbacks = callbacks
    const Ctor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor }).webkitSpeechRecognition
    this.supported = !!Ctor
    if (!Ctor) {
      this.callbacks.onStateChange?.('unsupported', 'Speech recognition is not supported in this browser.')
      return
    }
    this.rec = new Ctor()
    this.rec.continuous = false
    this.rec.interimResults = true
    this.rec.lang = 'en-US'
    this.rec.maxAlternatives = 1

    this.rec.onstart = () => this.callbacks.onStateChange?.('listening')
    this.rec.onspeechend = () => this.callbacks.onStateChange?.('processing')
    this.rec.onresult = (event) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        const text = result[0].transcript
        if (result.isFinal) this.finalTranscript += text
        else interim += text
      }
      if (interim) this.callbacks.onInterim?.(interim)
    }
    this.rec.onerror = (event) => {
      const err = event.error
      if (err === 'not-allowed') {
        this.callbacks.onStateChange?.('permission-denied', 'Microphone access was denied.')
      } else if (err === 'service-not-allowed') {
        // Distinct from a denied microphone. In Firefox this is what you get when speech
        // recognition is switched off in its AI controls or the model download was declined.
        this.callbacks.onStateChange?.(
          'service-blocked',
          'Speech recognition is blocked or not available in this browser. In Firefox, allow speech recognition (and its one-time model download) in Settings, under AI controls. You can type your answers instead.',
        )
      } else if (err === 'no-speech' || err === 'aborted') {
        this.callbacks.onStateChange?.('idle')
      } else {
        this.callbacks.onStateChange?.('error', `Speech recognition error: ${err}`)
      }
    }
    this.rec.onend = () => {
      // Recognition finished on its own (phrase ended, timeout or error): allow start() again.
      this.wantListening = false
      const text = this.finalTranscript.trim()
      this.finalTranscript = ''
      this.callbacks.onStateChange?.('idle')
      if (text) this.callbacks.onTranscript?.(text)
    }
  }

  get state(): SttState {
    return this.rec ? (this.rec as unknown as { __state?: SttState }).__state ?? 'idle' : 'unsupported'
  }

  /** Request permission from the assistant's Start gesture where possible. */
  primeMicrophone() {
    if (this.supported && !usesOffscreenPermission()) void requestDirectMicrophone()
  }

  /**
   * Begin listening. Safe to call again; restarts recognition.
   *
   * Chromium browsers don't show a microphone prompt for SpeechRecognition on
   * chrome-extension:// origins — it fails with `not-allowed` and the user must
   * grant access manually in settings. We use an offscreen document to request
   * the permission, which surfaces the normal permission bubble.
   */
  start() {
    if (!this.rec || this.wantListening) return
    this.callbacks.onBeforeStart?.()
    this.wantListening = true
    this.finalTranscript = ''
    if (this.micGranted) {
      this.beginRecognition()
      return
    }
    const permission = usesOffscreenPermission()
      ? chrome.runtime.sendMessage({ type: 'REQUEST_MIC_PERMISSION' }).then((response: { success: boolean }) => response.success)
      : requestDirectMicrophone()
    permission
      .then((granted) => {
        if (!this.wantListening) return
        if (granted) {
          this.micGranted = true
          if (this.wantListening) this.beginRecognition()
        } else {
          this.wantListening = false
          this.callbacks.onStateChange?.('permission-denied', 'Microphone access was denied.')
        }
      })
      .catch(() => {
        this.wantListening = false
        this.callbacks.onStateChange?.('permission-denied', 'Microphone access was denied.')
      })
  }

  private beginRecognition() {
    try {
      this.rec?.start()
    } catch {
      // Already started — ignore.
    }
  }

  /** Stop listening; pending finals are delivered via onTranscript on `end`. */
  stop() {
    this.wantListening = false
    try {
      this.rec?.stop()
    } catch {
      // ignore
    }
  }

  /** Hard abort; discards pending transcript. */
  abort() {
    this.wantListening = false
    this.finalTranscript = ''
    try {
      this.rec?.abort()
    } catch {
      // ignore
    }
  }

  dispose() {
    this.abort()
    this.rec = null
  }
}
