import type { Interpretation, InterpretRequest, LlmClient } from './types'

/**
 * HTTP client for the interpretation endpoint (server/api/interpret.ts).
 * The endpoint holds the LLM API key; the extension only ever sees the
 * normalized Interpretation JSON. Configured via VITE_INTERPRET_ENDPOINT at
 * build time; when unset the local deterministic interpreter is used.
 */

const VALID_INTENTS = new Set(['answer', 'correction', 'command', 'unknown'])

function isInterpretation(x: unknown): x is Partial<Interpretation> {
  return typeof x === 'object' && x !== null && VALID_INTENTS.has((x as Interpretation).intent)
}

export function createHttpClient(endpoint: string): LlmClient {
  return async (req: InterpretRequest) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      // The server times out its LLM call at 8s; give it a little longer, then
      // fall back to the local interpreter instead of stalling the voice loop.
      signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ utterance: req.utterance, field: req.field, fields: req.fields }),
    })
    if (!res.ok) throw new Error(`interpret endpoint ${res.status}`)
    const data: unknown = await res.json()
    if (!isInterpretation(data)) throw new Error('interpret endpoint returned malformed JSON')
    return data
  }
}

/** Build a client from the build-time env var, or null when not configured. */
export function clientFromEnv(): LlmClient | null {
  // Never call the network from tests — the local interpreter is deterministic.
  if (import.meta.env.VITEST) return null
  const endpoint = (import.meta.env as Record<string, string | undefined>).VITE_INTERPRET_ENDPOINT
  return endpoint ? createHttpClient(endpoint) : null
}

/** Whether this build has an endpoint configured, before any request succeeds. */
export function isLlmConfigured(): boolean {
  return !import.meta.env.VITEST && Boolean(import.meta.env.VITE_INTERPRET_ENDPOINT)
}
