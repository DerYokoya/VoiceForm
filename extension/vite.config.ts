import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import manifest from './public/manifest.json' with { type: 'json' }
import { toFirefoxManifest, type ChromiumManifest } from './build/firefoxManifest'
import { toSafariManifest } from './build/safariManifest'

// Firefox needs an extension id for MV3. This placeholder is fine for local
// testing; set VFFA_GECKO_ID to an id you own before publishing to AMO.
const GECKO_ID = process.env.VFFA_GECKO_ID ?? 'voice-form-assistant@example.invalid'

/** After CRXJS has written the Chromium manifest, rewrite it for Firefox. */
function firefoxManifest(): Plugin {
  let outDir = ''
  return {
    name: 'vffa-firefox-manifest',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const file = resolve(outDir, 'manifest.json')
      const built = JSON.parse(readFileSync(file, 'utf8')) as ChromiumManifest
      const converted = toFirefoxManifest(built, { geckoId: GECKO_ID })
      writeFileSync(file, JSON.stringify(converted, null, 2) + '\n')
    },
  }
}

function safariManifest(): Plugin {
  let outDir = ''
  return {
    name: 'vffa-safari-manifest',
    apply: 'build',
    enforce: 'post',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir) },
    closeBundle() {
      const file = resolve(outDir, 'manifest.json')
      const built = JSON.parse(readFileSync(file, 'utf8')) as ChromiumManifest
      writeFileSync(file, JSON.stringify(toSafariManifest(built), null, 2) + '\n')
    },
  }
}

// `vite build`                  -> dist/          (Chrome, Edge and other Chromium browsers)
// `vite build --mode firefox`   -> dist-firefox/  (Firefox 127+)
export default defineConfig(({ mode }) => {
  const firefox = mode === 'firefox'
  const safari = mode === 'safari'
  return {
    plugins: [react(), tailwindcss(), crx({ manifest }), ...(firefox ? [firefoxManifest()] : []), ...(safari ? [safariManifest()] : [])],
    build: firefox || safari ? { outDir: safari ? 'dist-safari' : 'dist-firefox', emptyOutDir: true } : {},
  }
})
