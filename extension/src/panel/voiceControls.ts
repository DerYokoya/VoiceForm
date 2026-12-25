export type VoiceControl = 'start' | 'mic' | 'mic_off' | 'pause' | 'resume' | 'stop_speech' | 'cancel'

const PHRASES: Record<VoiceControl, string[]> = {
  start: ['start assistant', 'start the assistant', 'start over'],
  mic: ['mic', 'mike', 'microphone', 'start mic', 'start listening'],
  mic_off: ['stop mic', 'stop mike', 'stop listening'],
  pause: ['pause', 'pause session'],
  resume: ['resume', 'resume session'],
  stop_speech: ['stop speech', 'stop speaking', 'stop talking'],
  cancel: ['cancel'],
}

/** Whole-phrase match only, so an answer that merely contains "pause" is not a command. */
export function matchVoiceControl(text: string): VoiceControl | null {
  const said = text.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
  const found = Object.entries(PHRASES).find(([, list]) => list.includes(said))
  return found ? (found[0] as VoiceControl) : null
}
