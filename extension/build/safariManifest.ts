import type { ChromiumManifest } from './firefoxManifest'

/** Convert the built Chromium manifest for Safari's persistent assistant window. */
export function toSafariManifest(src: ChromiumManifest): Record<string, unknown> {
  const { side_panel, background, permissions, ...rest } = src
  if (!side_panel?.default_path) throw new Error('manifest has no assistant panel path')
  return {
    ...rest,
    permissions: (permissions ?? []).filter((p) => p !== 'sidePanel' && p !== 'offscreen'),
    ...(background ? { background } : {}),
  }
}
