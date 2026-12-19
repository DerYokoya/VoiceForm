# Server

Vercel serverless functions that proxy LLM requests so the API key never ships in the extension.

- `api/interpret.ts` — interpretation endpoint (stub until Phase 4).

Deploy: `vercel` from this folder, or `vercel dev` locally. Set the provider key as an env var (e.g. `OPENAI_API_KEY` / `GEMINI_API_KEY`) in the Vercel dashboard — never in the repo.
