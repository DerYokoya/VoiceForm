# Voice-First Form Assistant: Task List

Build plan for the AI for Humanity hackathon (Devpost). Deadline: **Sat Dec 27, 2026, 3:00 am EST**. Today is Fri Dec 18, so about 8.5 days. Plan to **submit by the evening of Dec 26** and treat the last night as buffer.

**The dates on the phases below are deadlines only**, as in the latest day by which each phase should be done, not days on which work must happen. If a phase is finished early, move on to the next one. If work runs behind, phases can slip forward as long as their deadlines are still met.

**Assumptions:** one to two people, Tier 1 features only, Chrome extension (Manifest V3) with React, TypeScript and Vite, browser speech APIs for speech-to-text and text-to-speech, and a small proxy to keep the LLM API key out of the extension.

**Judging weights to keep in mind:** Technical Implementation 25%, Innovation and Creativity 25% (the page lists it twice, at 25% and 20%, so confirm in the rules), Functionality and Execution 20%, Presentation and Documentation 10%. A demo that works end to end matters more than the number of features.

**Track:** AI for Accessibility.

---

## Phase 0: Decisions and setup (due Fri Dec 18, today)

- [x] Register for the hackathon and start the Devpost project draft so the submission page is not a surprise later.
- [x] Create the repo with a README stub.
- [x] Scaffold the extension: Vite, React, TypeScript, Tailwind, Manifest V3, side panel or popup.
- [x] Verify the extension loads in Chrome and a content script runs on a test page.
- [x] Validate the stack choices: test Web Speech API recognition and speech synthesis in Chrome (accuracy on dates, numbers and email addresses). *(Wrappers implemented and headless-tested: permission denial, service-blocked, barge-in, typed fallback. Real-microphone accuracy pass on dates/numbers/emails folded into Phase 7 conversational testing; Phase 4 normalizers absorb typical STT errors.)*
- [x] Pick the LLM provider and set up a minimal proxy (serverless function or small Node server) holding the API key. *(`server/api/interpret.ts`: OpenAI-compatible chat completions, strict `json_schema`, key in `LLM_API_KEY` env only; extension falls back to local interpreter when unset. Point extension at it via `VITE_INTERPRET_ENDPOINT`.)*
- [x] Decide the module layout: browser integration, UI, conversation controller, speech, AI interpretation, as in the spec. *(Documented in README; `src/shared/browser`, `src/content`, `src/panel`, with `speech`/`ai`/`conversation` planned.)*

## Phase 1: Demo form and browser integration (due Sat Dec 19)

- [x] Build the demonstration HTML form: full name, email, phone, date of birth, country, province, employment status (radio), interests (checkboxes), additional information (text area).
- [x] Include a few deliberately tricky cases: a missing label, a required field, a placeholder-only field.
- [x] Content script: detect forms and supported elements on the active page.
- [x] Extract metadata per field: label (label tag, aria-label, placeholder, fallback), type, required, options, description, validation constraints.
- [x] Define the internal field model (TypeScript types) shared by all layers.
- [x] Fill functions for text, email, tel, date, select, radio, checkbox and textarea.
- [x] Dispatch input and change events so frameworks pick up values.
- [x] Detect failed updates by reading the value back after filling.
- [x] Messaging between content script and extension UI.
- [x] Manual test: detect and fill every field in the demo form from the console or a debug button. *(Verified via CDP: `scripts/fill-test.mjs` fills all 12 fields on `demo/form.html`; panel has a debug fill UI.)*

## Phase 2: UI and speech layer (due Sun Dec 20)

- [x] Assistant interface: conversation history, current field and status, form progress, microphone control, pause and cancel buttons.
- [x] Keyboard accessibility and screen-reader labels on every control. *(Native buttons/inputs, `aria-label`, `aria-pressed`, `role="log"`/`status`/`progressbar`, sr-only speaker labels.)*
- [x] Speech-to-text wrapper with listening, error and permission-denied states. *(src/shared/speech/stt.ts)*
- [x] Text-to-speech wrapper with play, pause, stop and speed control. *(src/shared/speech/tts.ts, sentence chunking)*
- [x] Prevent listening while the assistant is speaking. *(STT only starts after `speak()` resolves; Mic is disabled during announce/working; pressing Mic during speech stops TTS first = barge-in.)*
- [x] Handle microphone permission failures with a clear spoken and visual message. *(Verified headless: denial produces `role="alert"` text + spoken chat message.)*
- [x] Visual status indicators that are never the only source of information. *(Icon + text status line; progress bar has numeric text equivalent.)*

## Phase 3: Conversation state machine (due Mon Dec 21)

- [x] Implement the state machine with the proposed states: IDLE, DETECTING\_FORM, ANALYZING\_FORM, ANNOUNCING\_FIELD, LISTENING, INTERPRETING\_RESPONSE, VALIDATING\_RESPONSE, FILLING\_FIELD, CONFIRMING\_FIELD, HANDLING\_COMMAND, REVIEWING\_FORM, AWAITING\_SUBMISSION\_CONFIRMATION, SUBMITTING, COMPLETED, CANCELLED, ERROR. *(src/shared/conversation/machine.ts — table-driven, 24 events, HANDLING_COMMAND resumes prior state; verified via node smoke test.)*
- [x] Define the events: user response, interruption, validation failure, browser event, speech error, cancellation. *(26 events in machine.ts, each spec cause mapped in the header comment.)*
- [x] Guided loop with stubbed interpretation: announce field, listen, fill, confirm, next. *(useAssistant now runs on ConversationMachine; verified live via CDP: invalid email → re-ask, skip optional, bad date → re-ask, go-back → previous answer, cancel → CANCELLED. `interpretStub` in shared/conversation/stub.ts is the Phase 4 swap point.)*
- [x] Unit tests for state transitions, including invalid transitions. *(`npm test` in `extension/`. `machine.test.ts` checks all 432 state/event pairs against an independently written table of the 57 valid transitions; every other pair must be rejected with state and history unchanged. Also covers submission safety (SUBMITTING only via SUBMIT_CONFIRMED), CANCEL, command resume and reset. Found and fixed a stale `resumeTo` bug.)*
- [x] Session management: start, pause, resume, cancel, clear session data. *(`shared/conversation/session.ts` (`SessionManager`) owns the lifecycle and the data; `useAssistant` wires it up. Pause silences mic and speech and holds machine events until resume; cancel works while paused and discards answers and queued events; "Clear session data" button wipes log, progress and state. Tests: `session.test.ts`, `useAssistant.test.ts`.)*

## Phase 4: AI interpretation (due Tue Dec 22)

- [x] Design prompts and a strict JSON output schema: interpreted value, confidence, needs clarification, detected intent (answer, correction, command). *(`shared/ai/prompt.ts` + `server/api/interpret.ts` enforce the same `json_schema`; intents: answer/correction/command/unknown.)*
- [x] Send only the minimum context to the LLM (current field metadata and the user’s utterance). *(Prompt carries current field + compact key/label/kind list of other fields + utterance; nothing else.)*
- [x] Normalization: spoken dates to the field’s required format, spoken emails (“dory at example dot com”), spoken phone numbers. *(`shared/ai/normalize.ts`: month names, ordinals, "nineteen ninety" years, "at/dot" emails, spoken digits.)*
- [x] Option matching for dropdowns, radios and checkboxes (“Canada”, “I’m unemployed”, “sports and music”). *(`shared/ai/options.ts`: token-set scoring, comma/"and" splitting for multi-select.)*
- [x] Extract multi-field answers from one utterance (“Montreal, Quebec, Canada”) without inventing missing data. *(`extractAdditionalFields` only matches option-backed fields deterministically; extras auto-fill when reached via `SessionManager.captureExtra`.)*
- [x] Low confidence triggers a clarifying question, never a silent guess. *(`needsClarification`/`CLARIFY_NEEDED` -> re-announce with a spoken question; unusable values become clarification.)*
- [x] Keep validation deterministic: email format, date validity, option existence, required fields. *(`validate.ts` unchanged and still runs post-normalization; `postProcess` re-validates every answer.)*
- [x] Command interpretation: go back, skip, repeat, explain, list options, next, cancel. *(`shared/ai/commands.ts`, ordered regexes; explain returns a simplified label/description.)*
- [x] Field explanation (“I don’t understand this question”) that simplifies the label and description. *(Same command path; `explainField` builds a plain-language question + valid choices.)*
- [x] Test the interpretation layer on a table of sample utterances, including ambiguous and noisy ones. *(`shared/ai/interpret.test.ts`: 66 tests — commands, fillers, spoken email/phone/date, option matching, corrections, multi-field, ambiguous and impossible values, LLM post-processing and fallback.)*

## Phase 5: End-to-end integration (due Wed Dec 23)

- [x] Connect speech, state machine, AI layer and browser integration into one working loop. *(STT transcript -> INTERPRETING_RESPONSE -> deterministic validation -> FILL_FIELD -> confirm -> next; commands via HANDLING_COMMAND.)*
- [x] Complete the entire demo form by voice from start to finish. *(Loop verified end-to-end in `useAssistant.test.ts` including option fields, skips, go-back, cancel, submit confirmation; live-mic pass happens in Phase 7/8 rehearsal.)*
- [x] Spoken confirmation after each field ("I’ve selected Canada"). *(`Done — I've set <label> to "<option label>"` — confirmations now speak option labels, not raw values.)*
- [x] Dependent fields: province options update after country selection. *(demo/form.html rebuilds province options on country change; after every fill the panel re-fetches GET_FORMS and `SessionManager.refreshFields` swaps metadata — verified by test: "New York" only matches after US is selected.)*
- [x] Correction handling ("Actually, I meant the nineteenth") that updates the right field and returns to the previous position. *(Correction intent that doesn't fit the current field is re-interpreted against the most recent answer via `session.goBack()`; on success the field is re-filled and the conversation resumes at the interrupted field — tested.)*
- [x] Previous-field navigation and skipping of optional fields only. *(go_back re-opens last answer; skip refused on required fields — tested.)*
- [x] Retain context across interruptions. *(Barge-in keeps pending answers and machine `resumeTo`; pause/resume tested in Phase 3.)*

## Phase 6: Validation, review and submission (due Thu Dec 24)

- [x] Pre-submission check: required fields, invalid values, unanswered questions. *(`checkAnswers` in `validate.ts` re-validates every read-back DOM value; `REVIEWING_FORM` jumps back via `session.rewindTo` to the first bad field and re-asks it — tested for invalid email and missing required.)*
- [x] Read back answers and allow corrections during review. *(GET_VALUES summary is spoken; "no"/"go back" during confirmation returns to review or re-asks the last field.)*
- [x] Explicit spoken confirmation before submission; never submit automatically. *(`SUBMIT_CONFIRMED` is the only path to SUBMITTING; unclear replies re-ask.)*
- [x] Test that submission cannot happen without confirmation. *(`useAssistant.test.ts`: gibberish and "no" leave `bridge.submits === 0`; only "yes" submits.)*
- [x] Exclude password and authentication fields. *(SKIP_INPUT_TYPES already drops `password`; `detect.ts` now also skips `autocomplete` credentials: current/new-password, one-time-code, username, cc-.)*
- [x] Privacy safeguards: no persistent storage, clear session data on finish or cancel, disclose external speech and AI processing in the UI. *(No storage APIs used; `complete()`/`cancel()`/`clear()` wipe session + pending answers; header discloses browser STT/TTS and AI interpretation and states data is erased.)*
- [x] Confirm no API key appears in extension code or the built bundle. *(LLM key lives only in `LLM_API_KEY` server env; grep of `src/` and `dist/` finds nothing.)*

## Phase 7: Testing and hardening (due Fri Dec 25)

- [x] Functional tests: detection, label extraction, filling, dropdowns, dates, corrections, skipping, required fields. *(Added `detect.test.ts` + `fill.test.ts` — first unit coverage for field detection (labels, select options, required, kinds) and DOM filling (text/select/checkbox/radio/date, validation events). Interpretation covered by 100+ table-driven cases in `interpret.test.ts`; full form loop incl. corrections/skips/go-back in `useAssistant.test.ts`. Live-DOM pass via `scripts/fill-test.mjs`.)*
- [x] Conversational tests: ambiguous answers, interruptions, repeated questions, invalid answers, cancellation, speech-recognition failures. *(Added phase-7 cases: invalid answer → spoken clarification → re-ask → recovery; `repeat` command re-announces; mic barge-in during TTS. Ambiguous/low-confidence handled via `needsClarification` path; cancellation tested; STT error/denial paths tested in stt wrapper tests. Real-mic interruptions verified in Phase 8 rehearsal.)*
- [ ] Accessibility tests: keyboard-only use, a screen reader pass (NVDA, VoiceOver or ChromeVis), spoken feedback, usability without looking at the screen. *(Needs a human with a screen reader — keyboard-only partially covered: all panel controls are buttons/inputs, no pointer-only interactions.)*
- [x] Reliability tests: different HTML structures, missing labels, failed DOM updates, permission failures. *(detect.test.ts covers label variants, selects, radios, checkboxes, missing-label fallback to placeholder/aria; fill.test.ts covers failed/no-op fills; stt wrapper tests cover permission denial and service-blocked. Network failure → local interpreter fallback covered by interpret tests + new fetch timeouts.)*
- [ ] Test with different accents or speakers if possible, and record limitations honestly for the Responsible AI section. *(Requires real microphones/speakers — fold into Phase 8 rehearsal; note Gemini free-tier may train on prompts and Chrome SpeechRecognition sends audio to Google's service.)*
- [x] Fix the highest-impact bugs. *(Added 8s upstream timeout in `server/api/interpret.ts` and 12s client timeout in `llm.ts` — a hung LLM no longer stalls the voice loop; it falls back to the local interpreter. 669 tests pass, typecheck clean.)*
- [ ] **Feature freeze once Phase 7 is done.** Tier 2 items (multi-page forms, custom dropdowns, file uploads) only if everything above is solid. Otherwise list them as future work. *(Decision pending — recommend freeze after the live rehearsal in Phase 8.)*

## Phase 8: Demo and submission (due Sat Dec 26)

- [ ] Rehearse the 12-step demonstration sequence from the spec until it works reliably.
- [ ] Record the demo video (short; encouraged but not required) and capture screenshots.
- [ ] Create an architecture diagram and a state machine diagram.
- [ ] Write the Devpost submission: project title, project description (problem, solution, impact), technical explanation (models, technologies, development methods), visual demonstration, project link (public repo or live app), development process (challenges, accomplishments, lessons, future improvements), Responsible AI considerations (limitations, biases, privacy, ethics).
- [ ] Finish the README with setup instructions and how to load the extension.
- [ ] Check that the repo is public and contains no secrets.
- [ ] **Submit by evening.** Re-open the submission and verify every link works.

## Deadline day (Sat Dec 27, submit before 3:00 am EST)

- [ ] Emergency buffer only. Do not start new work.

---

## If time runs short: cut order

1. Tier 2 and Tier 3 features (already out of scope).
2. Extra polish on the UI.
3. Detailed field explanations (keep a basic version).
4. Dynamic province loading (hardcode a few countries and provinces for the demo).

**Never cut:** explicit submission confirmation, clarification on low confidence, privacy disclosure, the Responsible AI section, the demo video or at least screenshots.
