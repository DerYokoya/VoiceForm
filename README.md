# Voice-First Form Assistant

A browser extension that lets people complete online forms through conversation. It reads each question aloud, listens to the answer, turns natural speech into the exact format the form expects, fills the field, and never submits anything until the user says yes.

Built for people with visual and motor disabilities, for the **AI for Humanity** hackathon (track: AI for Accessibility).

> "Canada" instead of scrolling a 200-item dropdown. "December eighteenth, two thousand six" instead of fighting a date picker. "dory at example dot com" instead of typing an email.

## Demo screenshots

### Guided form completion

The side panel shows the current question and microphone status alongside the form.

![Demo form with the assistant listening for the full name](docs/screenshots/form-listening.png)

### Submission confirmation

After review and explicit confirmation, the demo form displays a success message and scrolls to it. The assistant shows the submission feedback and LLM status in the side panel.

![Submitted demo form with a success message and assistant feedback](docs/screenshots/form-submitted.png)

## What it does

- **Guided conversation.** Detects the form on the page, then asks one question at a time and reads the label, whether it is required, and the available options.
- **Understands natural speech.** Spoken dates, emails and phone numbers are normalised; "I'm unemployed" or "sports and music" are matched to radio buttons, dropdowns and checkboxes; "Montreal, Quebec, Canada" can answer several fields at once.
- **Never guesses.** Low-confidence or ambiguous answers trigger a spoken clarifying question instead of a silent fill. Every answer is re-validated by deterministic code, even when an LLM produced it.
- **Stays in the user's control.** Say *go back*, *skip*, *repeat*, *explain*, *what are my options*, *actually I meant…* or *cancel* at any time. Required fields cannot be skipped.
- **Review before submit.** Required and invalid fields are re-checked against the live page, every answer is read back, and the form is submitted only after an explicit "yes".
- **Private by design.** No accounts, no database, no persistent storage. Session data is wiped on finish, cancel or "Clear session data". Password inputs and fields marked as credentials via `autocomplete` are never read or filled.
- **Works without an AI service.** A deterministic local interpreter handles everything offline; the LLM path is optional and falls back to it on any failure.
- **Accessible UI.** Keyboard operable, labelled controls, live-region status, speech speed control, and a typed-answer box when speech recognition is unavailable.

## How it works

![Architecture diagram](docs/architecture.png)

The conversation is driven by an explicit, table-driven state machine (16 states, 27 events, 57 valid transitions). Everything else is rejected and leaves the state unchanged, so the assistant cannot, for example, start listening while it is speaking or reach `SUBMITTING` without `SUBMIT_CONFIRMED`.

![State machine diagram](docs/state-machine.png)

Editable sources: `docs/architecture.dot` and `docs/state-machine.dot` (Graphviz; `dot -Tpng file.dot -o file.png`).

## Setup

### Download the Chromium extension

Get `VoiceForm-Chrome-v0.0.1.zip` from [GitHub Releases](https://github.com/DerYokoya/VoiceForm/releases/latest). Extract the ZIP into a folder you can keep on your computer, then follow the steps below.

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Pin Voice-First Form Assistant from the extensions menu and open its side panel.

The release build is configured for the hosted LLM endpoint and falls back to local interpretation if it is unavailable. Microphone access depends on browser support and permissions.

### Build from source

**Requirements:** [Node.js](https://nodejs.org) 24 LTS (or 22.22.2+ within 22) and Chrome, Edge or another Chromium browser. Firefox is covered under [Browser support](#browser-support).

```sh
git clone https://github.com/DerYokoya/VoiceForm.git
cd VoiceForm/extension
npm ci
npm run build        # outputs extension/dist
```

If you downloaded a ZIP, unzip it, open a terminal in its `extension` folder and run the last two commands.

This build uses the local interpreter. To build with the AI model, see [LLM interpretation](#optional-llm-interpretation).

### Load the extension in Chrome / Edge

1. Open `chrome://extensions` (Edge: `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension/dist` folder.
4. Pin the extension from the puzzle-piece menu, then click its icon to open the side panel.

After changing code, run `npm run build` again, press reload on the extension card and refresh the form page.

### Troubleshooting

| Problem | Fix |
|---|---|
| "Could not reach the page" | Refresh the page. The extension only runs on `http://` and `https://` pages. |
| `npm ci` fails with `EPERM` (Windows) | Stop `npm run dev`, close editors using the folder, delete `node_modules` and retry. |
| Microphone blocked | Check `chrome://settings/content/microphone`, or type your answers. |
| A name is misheard | Type it in the answer box. |

### Try it on the demo form

The extension only runs on `http://` and `https://` pages, so serve the demo form over HTTP (opening the file directly will not work):

```sh
# from the repository root
npx http-server demo -p 8123
```

1. Open <http://localhost:8123/form.html>. If the tab was already open when you loaded the extension, reload it once.
2. Click the extension icon. The assistant opens in the browser side panel.
3. Press **Start** and allow microphone access if Chrome asks. If it never asks, or you denied it, check `chrome://settings/content/microphone`; the panel also says out loud and in text when the microphone is blocked, and you can type answers instead.
4. Answer out loud (or type in the answer box). When it asks, say "yes" to submit.

Things to try: `Canada` → `Quebec` (the province list updates after the country), `my email is dory at example dot com`, `December eighteenth two thousand six`, `actually I meant the nineteenth`, `skip`, `go back`, `what are my options`, `explain`, `cancel`.

The demo form deliberately includes awkward cases: a field with only a placeholder, a field with only an `aria-label`, required and optional fields, and dependent dropdowns.

### Voice commands

| Say | Effect |
|---|---|
| "go back", "undo", "previous" | Re-ask the last answered field |
| "skip", "next question", "move on" | Skip an optional field (required fields refuse) |
| "repeat", "say that again" | Ask the current question again |
| "what are my options" | Read the choices for the current field |
| "explain", "I don't understand" | Plain-language explanation of the field |
| "actually I meant …" | Correct the current or most recent answer |
| "go to email", "jump to phone" | Jump to a named field |
| "cancel", "stop" | End the session (nothing is submitted) |
| "yes" / "no" (at the end) | Submit / go back and review |

### Optional: LLM interpretation

An LLM handles loose phrasing better. A small proxy in `server/` keeps the API key out of the extension. You need a Vercel account and an API key.

```sh
npm install -g vercel
cd server
vercel login
vercel                                   # create the project
vercel env add LLM_API_KEY production    # paste the key when asked
vercel --prod                            # deploy with the key
```

`LLM_BASE_URL` (default `https://api.openai.com/v1`) and `LLM_MODEL` (default `gpt-4o-mini`) are optional. Set a spending limit with your provider, because the proxy has no authentication or rate limit.

Then build with your production address. In macOS, Linux or Git Bash:

```sh
cd ../extension
VITE_INTERPRET_ENDPOINT=https://voice-form-assistant-ashy.vercel.app/api/interpret npm run build
```

In Windows PowerShell:

```powershell
cd ..\extension
$env:VITE_INTERPRET_ENDPOINT="https://voice-form-assistant-ashy.vercel.app/api/interpret"
npm run build
```

If you host your own proxy, replace the URL with its `/api/interpret` endpoint. Reload the extension afterwards. The header badge shows **LLM configured · awaiting response** until an answer is processed successfully by the model, then **LLM active**. **Local fallback** means the last model request failed. **Local mode** means no endpoint was configured. Voice commands are handled locally and leave the badge unchanged.

The extension sends the utterance and the form's field metadata (labels, types, options) to your proxy, which forwards only the current field plus the other fields' keys, labels and types to the model. Values the user has already entered are never sent. Responses are forced into a strict JSON schema, post-processed and re-validated locally. If the endpoint is unset, slow (12 s client / 8 s server timeouts) or returns anything malformed, the local interpreter takes over. Never commit keys; `.env*` files are git-ignored.

## Browser support

| Browser | Build | UI | Speech in | Speech out |
|---|---|---|---|---|
| Chrome, Edge, other Chromium | `npm run build` → `dist/` | side panel | yes | yes |
| Firefox 140+ (desktop) | `npm run build:firefox` → `dist-firefox/` | sidebar | Firefox 160+ (on-device); typed answers before that | yes |
| Firefox for Android | not supported (no sidebars) | – | – | – |
| Safari (macOS, experimental) | `npm run build:safari` → `dist-safari/` | separate assistant window | Web Speech API where available; typed fallback | Web Speech API; Mac verification pending |

`npm run build:all` builds both. The extension is built once; for Firefox only the manifest is rewritten (`build/firefoxManifest.ts`): `sidePanel` → `sidebar_action`, `service_worker` → `background.scripts`, plus the Gecko id and minimum version.

**Try it in Firefox:** `npm run build:firefox`, then either `npm run start:firefox` (needs Firefox installed) or `about:debugging` → This Firefox → Load Temporary Add-on → `dist-firefox/manifest.json`. Click the toolbar icon to toggle the sidebar. Firefox treats site access as opt-in: if the assistant says it can't reach the page, open `about:addons` → the extension → Permissions and allow access to all sites.

**Speech recognition in Firefox** runs on the device and asks once to download a model; it can be switched off under Settings → AI controls. When recognition is missing or blocked the panel shows a text box so answers can be typed instead.

**Before publishing to AMO:** set `VFFA_GECKO_ID` to an extension id you own (the default is a placeholder). `npm run lint:firefox` runs Mozilla's linter; `npm run package:firefox` makes the upload zip.

**Safari for Mac:** The assistant opens in a separate window connected to the original form tab. Build with `npm run build:safari` and package with Xcode's `safari-web-extension-packager`. See [Safari Mac setup and testing](docs/safari-mac.md). The build passes locally, but speech input and output still need verification in Safari on a Mac. Safari for iOS is not supported yet.

## Tests

```sh
cd extension
npm test            # 702 tests, no browser or microphone needed
npm run typecheck
```

- `conversation/machine.test.ts`: every state/event pair (432) checked against an independently written table of the 57 valid transitions; submission can only be reached through `SUBMIT_CONFIRMED`.
- `conversation/session.test.ts`: session lifecycle (start, pause, resume, cancel, complete, clear) and field tracking.
- `ai/interpret.test.ts`: 66 tests including a 37-row utterance table: commands, fillers, spoken email/phone/date, option matching, corrections, multi-field answers, ambiguous and impossible values, LLM post-processing and fallback.
- `panel/useAssistant.test.ts`: the whole voice loop with fake speech and a fake page, including skips, go-back, corrections, cancellation and "submission never happens without confirmation".
- `browser/detect.test.ts`, `browser/fill.test.ts`, `speech/*.test.ts`, `build/firefoxManifest.test.ts`.

`scripts/` holds Chrome DevTools Protocol helpers used for live end-to-end checks against the demo form (`fill-test.mjs` fills every field of `demo/form.html`).

## Project layout

```
extension/            Manifest V3 extension (Vite, React, TypeScript, Tailwind)
  src/panel/          side-panel UI and the conversation controller (useAssistant)
  src/content/        content script: answers GET_FORMS / GET_VALUES / FILL_FIELD / SUBMIT_FORM
  src/background.ts   opens the panel (Chromium) or toggles the sidebar (Firefox)
  src/shared/
    browser/          form detection, label/option extraction, DOM filling with read-back
    speech/           Web Speech API wrappers (STT, TTS)
    ai/               command detection, normalisation, option matching, LLM client, post-processing
    conversation/     state machine, session manager, deterministic validation
server/               optional Vercel proxy that keeps the LLM API key off the client
demo/                 the controlled demo form
docs/                 architecture and state-machine diagrams (SVG, PNG, Graphviz source)
scripts/              CDP test helpers
```

Design notes live in `Form Audio.md` (specification) and `Voice-First Form Assistant Task List.md` (build plan).

## Privacy and limitations

- Speech recognition uses the browser's Web Speech API. In Chromium the audio is processed by the browser vendor's speech service; in Firefox 160+ it runs on-device. The panel discloses this.
- If you enable the LLM proxy, the utterance text and field metadata go to your chosen provider. Pick one whose terms exclude training on API data.
- Nothing is persisted. Answers live in memory for the session only; values already written into the page remain in the page if you cancel.
- Scope today: standard HTML forms (text, email, tel, date, select, radio, checkbox, textarea), the first form detected on a page, English (`en-US`) speech.
- Not supported yet: multi-page forms, custom (non-native) dropdowns, file uploads, CAPTCHA assistance (the state machine reserves a `CAPTCHA_DETECTED` event, but nothing detects CAPTCHAs yet; the assistant never tries to solve one).
- Speech recognition accuracy varies by accent, speaking style and microphone, and has not yet been evaluated across diverse speakers. A full screen-reader pass (NVDA, VoiceOver) is still outstanding. The typed-answer box and the confirmation step exist so that recognition errors are caught rather than trusted.
