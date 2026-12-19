import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Loads background.ts fresh against whichever browser APIs the test installs. */
async function load() {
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
