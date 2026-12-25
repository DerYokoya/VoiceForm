import { describe, expect, it } from 'vitest'
import { microphoneGuidance } from './microphoneGuidance'

describe('microphone guidance', () => {
  it.each([
    ['Mozilla Firefox/160.0', 'Firefox'],
    ['Mozilla Chrome/140.0 Safari/537.36 Edg/140.0', 'Edge'],
    ['Mozilla Chrome/140.0 Safari/537.36', 'Chrome'],
    ['Mozilla Version/18.0 Safari/605.1', 'Safari'],
  ])('uses the hosting browser settings for %s', (agent, browser) => {
    expect(microphoneGuidance(agent)).toContain(`In ${browser},`)
    expect(microphoneGuidance(agent)).toContain('type your answers')
  })

  it('provides general guidance for an unknown browser', () => {
    expect(microphoneGuidance('Unknown')).toContain('browser and operating system')
  })
})
