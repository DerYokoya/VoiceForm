import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Loads background.ts fresh against whichever browser APIs the test installs. */
async function load() {
  const chrome = g.chrome as { runtime?: unknown }
  chrome.runtime ??= { onMessage: { addListener: vi.fn() }, getURL: (path: string) => `safari-extension://test/${path}` }
  vi.resetModules()
  await import('./background')
}

const g = globalThis as Record<string, unknown>

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  delete g.chrome
  delete g.browser
  vi.restoreAllMocks()
})

describe('background (toolbar icon opens the UI)', () => {
  it('opens a persistent assistant window bound to the Safari form tab', async () => {
    const create = vi.fn(() => Promise.resolve())
    const addListener = vi.fn()
    g.chrome = { action: { onClicked: { addListener } }, windows: { create } }
    await load()
    const onClick = addListener.mock.calls[0][0] as (tab: { id: number }) => void
    onClick({ id: 42 })
    expect(create).toHaveBeenCalledWith({
      url: 'safari-extension://test/src/panel/index.html?targetTabId=42',
      type: 'popup', width: 440, height: 760,
    })
  })

  it('Chromium: opens the side panel when the action is clicked', async () => {
    const setPanelBehavior = vi.fn(() => Promise.resolve())
    const addListener = vi.fn()
    g.chrome = { sidePanel: { setPanelBehavior }, action: { onClicked: { addListener } } }

    await load()
    expect(setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true })
    expect(addListener).not.toHaveBeenCalled()
  })

  it('Chromium: logs instead of throwing when the side panel call fails', async () => {
    g.chrome = {
      sidePanel: { setPanelBehavior: () => Promise.reject(new Error('nope')) },
      action: { onClicked: { addListener: vi.fn() } },
    }
    await load()
    await new Promise((r) => setTimeout(r, 0))
    expect(console.error).toHaveBeenCalled()
  })

  it('Firefox: no sidePanel API, so the action toggles the sidebar', async () => {
    const toggle = vi.fn(() => Promise.resolve())
    const addListener = vi.fn()
    g.chrome = { action: { onClicked: { addListener } } } // no sidePanel, as in Firefox
    g.browser = { sidebarAction: { toggle } }

    await load()
    expect(addListener).toHaveBeenCalledTimes(1)
    expect(toggle).not.toHaveBeenCalled()

    const onClick = addListener.mock.calls[0][0] as () => void
    onClick()
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  it('does not throw in an environment with neither API', async () => {
    g.chrome = { action: { onClicked: { addListener: vi.fn() } } }
    await expect(load()).resolves.toBeUndefined()
  })
})
