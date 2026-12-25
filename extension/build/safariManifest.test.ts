import { describe, expect, it } from 'vitest'
import source from '../public/manifest.json'
import { toSafariManifest } from './safariManifest'
import type { ChromiumManifest } from './firefoxManifest'

describe('Safari manifest', () => {
  it('removes Chromium-only UI and microphone permissions while retaining the background and content scripts', () => {
    const out = toSafariManifest(source as unknown as ChromiumManifest)
    expect(out).not.toHaveProperty('side_panel')
    expect(out.permissions).toEqual(['activeTab', 'scripting'])
    expect(out.background).toEqual(source.background)
    expect(out.content_scripts).toEqual(source.content_scripts)
  })

  it('requires an assistant page in the source manifest', () => {
    expect(() => toSafariManifest({ name: 'Example' })).toThrow(/assistant panel/)
  })
})
