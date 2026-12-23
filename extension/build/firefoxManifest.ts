/**
 * Derive the Firefox manifest from the Chromium one.
 *
 * The extension is built once (CRXJS bundles the panel, content script and
 * background for the Chromium manifest); for Firefox only the manifest differs:
 *
 *   Chromium                         Firefox
 *   ------------------------------   ----------------------------------------
 *   "sidePanel" permission           not supported -> removed
 *   side_panel.default_path          sidebar_action.default_panel
 *   background.service_worker        background.scripts (event page); Firefox
 *                                    has no extension service workers
 *   (no extension id needed)         browser_specific_settings.gecko.id
 *
 * Content scripts, host_permissions and the action are valid in both.
 */

export interface ChromiumManifest {
  name: string
  permissions?: string[]
  side_panel?: { default_path?: string }
  background?: { service_worker?: string; type?: string }
  action?: { default_title?: string }
  [key: string]: unknown
}

export interface FirefoxOptions {
  /** Extension id, e.g. "name@your-domain.example". Required by Firefox for MV3. */
  geckoId: string
  /**
   * Oldest Firefox that can run this. Two floors apply: 127 is the first release
   * where MV3 host permissions are offered in the install prompt (before that a
   * content script silently never runs), and 140 is the first that understands
   * `data_collection_permissions`, which AMO asks for.
   */
  minVersion?: string
}

/** Permissions that exist only in Chromium; Firefox rejects or warns on them. */
const CHROMIUM_ONLY_PERMISSIONS = new Set(['sidePanel', 'offscreen'])

export function toFirefoxManifest(src: ChromiumManifest, opts: FirefoxOptions): Record<string, unknown> {
  const { side_panel, background, permissions, ...rest } = src

  const panel = side_panel?.default_path
  if (!panel) throw new Error('manifest has no side_panel.default_path; Firefox would have no UI to open')

  const out: Record<string, unknown> = {
    ...rest,
    permissions: (permissions ?? []).filter((p) => !CHROMIUM_ONLY_PERMISSIONS.has(p)),
    sidebar_action: {
      default_title: src.action?.default_title ?? src.name,
      default_panel: panel,
      open_at_install: false,
    },
    browser_specific_settings: {
      gecko: {
        id: opts.geckoId,
        strict_min_version: opts.minVersion ?? '140.0',
        // Nothing is sent anywhere by the extension itself today. Revisit when the
        // AI interpretation layer starts sending answers to the proxy.
        data_collection_permissions: { required: ['none'] },
      },
    },
  }

  if (background?.service_worker) {
    out.background = { scripts: [background.service_worker], ...(background.type ? { type: background.type } : {}) }
  } else if (background) {
    out.background = background
  }

  return out
}
