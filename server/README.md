# Server

Vercel serverless functions that proxy LLM requests so the API key never ships in the extension.

- `api/interpret.ts` — interpretation endpoint (Phase 4). OpenAI-compatible chat completions with a strict JSON schema; the extension falls back to its deterministic local interpreter when the endpoint is unset or fails.

Deploy: `vercel` from this folder, or `vercel dev` locally. Set `LLM_API_KEY` (and optionally `LLM_BASE_URL`, `LLM_MODEL`) in the Vercel dashboard — never in the repo. Point the extension at it with `VITE_INTERPRET_ENDPOINT` at build time; without it the local interpreter handles everything offline.
