/** A quiet, short tone that signals the answer microphone is ready. */
export class ListeningCue {
  private context: AudioContext | null = null

  /** Call from a user gesture when possible to satisfy autoplay policies. */
  prime() {
    try {
      if (typeof AudioContext === 'undefined') return
      this.context ??= new AudioContext()
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
    } catch {
      // Audio feedback is optional when the browser cannot provide it.
    }
  }

  play() {
    this.prime()
    const ctx = this.context
    if (!ctx || ctx.state !== 'running') return
    try {
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      const now = ctx.currentTime
      oscillator.type = 'sine'
      oscillator.frequency.value = 660
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(0.035, now + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
      oscillator.connect(gain)
      gain.connect(ctx.destination)
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
      oscillator.start(now)
      oscillator.stop(now + 0.15)
    } catch {
      // A closed or unavailable audio device must not interrupt listening.
    }
  }

  dispose() {
    if (this.context) void this.context.close().catch(() => {})
    this.context = null
  }
}
