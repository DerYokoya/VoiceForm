# Voice-First Form Assistant

Chrome extension that lets users complete online forms through conversation, built for people with visual and motor disabilities.

**Status:** Phase 0, scaffold. Extension loads in Chrome; form detection and field-metadata extraction work on the smoke-test page. Speech, AI interpretation and the conversation loop are not implemented yet.

See `Voice-First Form Assistant Task List.md` for the build plan and `Form Audio.md` for the spec.

## Layout

- `extension/` — Chrome MV3 extension (Vite + React + TypeScript + Tailwind). Side-panel UI in `src/panel`, content script in `src/content`, shared types/logic in `src/shared`.
- `server/` — Vercel serverless proxy for LLM calls (keeps API keys out of the extension).
- `demo/` — demo HTML form(s). Serve with any static server, e.g. `npx http-server demo -p 8123`.

## Run the extension

```sh
cd extension
npm install
npm run build
```

Then `chrome://extensions` → Developer mode → Load unpacked → `extension/dist`. Or `npm run dev` for HMR.

## Browser support

| Browser | Build | UI | Speech in | Speech out |
|---|---|---|---|---|
| Chrome, Edge, other Chromium | `npm run build` → `dist/` | side panel | yes | yes |
| Firefox 140+ (desktop) | `npm run build:firefox` → `dist-firefox/` | sidebar | Firefox 160+ (on-device); typed answers before that | yes |
| Firefox for Android | not supported (no sidebars) | – | – | – |
| Safari | not supported yet (see below) | – | – | – |

`npm run build:all` builds both. The extension is built once; for Firefox only the manifest is rewritten
(`build/firefoxManifest.ts`): `sidePanel` → `sidebar_action`, `service_worker` → `background.scripts`, plus
the Gecko id and minimum version.

**Try it in Firefox:** `npm run build:firefox`, then either `npm run start:firefox` (needs Firefox installed),
or `about:debugging` → This Firefox → Load Temporary Add-on → `dist-firefox/manifest.json`. Click the toolbar
icon to toggle the sidebar. Firefox treats site access as opt-in: if the assistant says it can't reach the
page, open `about:addons` → the extension → Permissions and allow access to all sites.

**Speech recognition in Firefox** runs on the device and asks once to download a model; it can be switched off
under Settings → AI controls. When recognition is missing or blocked the panel shows a text box so answers can
be typed instead.

**Before publishing to AMO:** set `VFFA_GECKO_ID` to an extension id you own (the default is a placeholder),
and revisit `data_collection_permissions` in `build/firefoxManifest.ts` once answers are sent to the AI proxy.
`npm run lint:firefox` runs Mozilla's linter; `npm run package:firefox` makes the upload zip.

**Safari** has no side panel or sidebar API, and a popup closes when it loses focus, which would end a voice
session. It needs a different UI surface (for example a panel injected into the page) plus conversion with
Xcode's `safari-web-extension-converter`. Not attempted yet.

## Tests

```sh
cd extension
npm test            # one run
npm run test:watch  # re-run on change
npm run typecheck
```

- `src/shared/conversation/machine.test.ts` — every state/event pair of the conversation state machine, valid and invalid.
- `src/shared/conversation/session.test.ts` — session lifecycle (start, pause, resume, cancel, complete, clear) and field tracking.
- `src/panel/useAssistant.test.ts` — the controller hook with fake speech and a fake content script (no browser or mic needed).

## Module layout (per spec §6)

`src/shared/browser` (DOM/forms) · `src/content` (content script bridge) · `src/panel` (UI) · planned: `src/shared/speech`, `src/shared/ai`, `src/shared/conversation` (state machine).
