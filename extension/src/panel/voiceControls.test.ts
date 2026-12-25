import { describe, expect, it } from 'vitest'
import { matchVoiceControl } from './voiceControls'

describe('matchVoiceControl', () => {
  it('matches button names', () => {
    expect(matchVoiceControl('Start assistant.')).toBe('start')
    expect(matchVoiceControl('Stop speech')).toBe('stop_speech')
    expect(matchVoiceControl('Mic')).toBe('mic')
    expect(matchVoiceControl('pause')).toBe('pause')
  })
  it('ignores ordinary answers', () => {
    expect(matchVoiceControl('Mike Smith')).toBeNull()
    expect(matchVoiceControl('I want to pause my studies')).toBeNull()
  })
})
