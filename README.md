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
