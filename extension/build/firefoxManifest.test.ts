import { describe, expect, it } from 'vitest'
import source from '../public/manifest.json'
import { toFirefoxManifest, type ChromiumManifest, type FirefoxOptions } from './firefoxManifest'

const OPTS: FirefoxOptions = { geckoId: 'test@example.invalid' }
const chromium = source as unknown as ChromiumManifest
const convert = (m: ChromiumManifest = chromium, o = OPTS) => toFirefoxManifest(m, o) as Record<string, any>

describe('toFirefoxManifest', () => {
  it('drops Chromium-only manifest keys', () => {
    const out = convert()
    expect(out.permissions).not.toContain('sidePanel')
    expect(out).not.toHaveProperty('side_panel')
  })

  it('keeps the permissions Firefox understands', () => {
    expect(convert().permissions).toEqual(['activeTab', 'scripting'])
  })

  it('turns the side panel into a sidebar that points at the same page', () => {
    const out = convert()
    expect(out.sidebar_action).toEqual({
      default_title: 'Voice-First Form Assistant',
      default_panel: 'src/panel/index.html',
      open_at_install: false,
    })
  })

  it('falls back to the extension name for the sidebar title', () => {
    const out = convert({ name: 'My Ext', side_panel: { default_path: 'p.html' } })
    expect(out.sidebar_action.default_title).toBe('My Ext')
  })

  it('replaces the service worker with background scripts (Firefox has no extension service workers)', () => {
    const out = convert()
    expect(out.background).toEqual({ scripts: ['src/background.ts'], type: 'module' })
    expect(out.background).not.toHaveProperty('service_worker')
  })

  it('omits the background type when the source has none', () => {
    const out = convert({ name: 'x', side_panel: { default_path: 'p.html' }, background: { service_worker: 'bg.js' } })
    expect(out.background).toEqual({ scripts: ['bg.js'] })
  })

  it('passes through a background that has no service worker', () => {
    const bg = { scripts: ['a.js'] }
    const out = convert({ name: 'x', side_panel: { default_path: 'p.html' }, background: bg as never })
    expect(out.background).toEqual(bg)
  })

  it('sets the Gecko id and a minimum version that supports host permissions and data collection keys', () => {
    const gecko = convert().browser_specific_settings.gecko
    expect(gecko.id).toBe('test@example.invalid')
    expect(parseInt(gecko.strict_min_version)).toBeGreaterThanOrEqual(140)
    expect(gecko.data_collection_permissions).toEqual({ required: ['none'] })
  })

  it('lets the caller choose the minimum version', () => {
    const gecko = convert(chromium, { ...OPTS, minVersion: '150.0' }).browser_specific_settings.gecko
    expect(gecko.strict_min_version).toBe('150.0')
  })

  it('leaves content scripts, host permissions and the action untouched', () => {
    const out = convert()
    expect(out.content_scripts).toEqual(chromium.content_scripts)
    expect(out.host_permissions).toEqual(chromium.host_permissions)
    expect(out.action).toEqual(chromium.action)
    expect(out.manifest_version).toBe(3)
  })

  it('does not modify the Chromium manifest it was given', () => {
    const copy = JSON.parse(JSON.stringify(chromium))
    convert()
    expect(chromium).toEqual(copy)
  })

  it('refuses a manifest with no panel, since Firefox would have no UI', () => {
    expect(() => convert({ name: 'x' })).toThrow(/side_panel/)
  })
})
