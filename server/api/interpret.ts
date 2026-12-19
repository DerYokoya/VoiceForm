// Vercel serverless function: POST /api/interpret
// Keeps the LLM API key out of the extension bundle.
// Provider is intentionally abstracted; Phase 4 fills in prompts/schema.

interface InterpretRequest {
  utterance: string
  field: { label: string; kind: string; options?: { value: string; label: string }[] }
}

interface InterpretResponse {
  value: string | null
  confidence: number
  needsClarification: boolean
  intent: 'answer' | 'command' | 'correction' | 'unknown'
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return Response.json({ error: 'POST only' }, { status: 405 })

  const { utterance, field } = (await req.json()) as InterpretRequest
  if (!utterance || !field) return Response.json({ error: 'Missing utterance or field' }, { status: 400 })

  // TODO(Phase 4): call the chosen LLM provider with a strict JSON schema.
  // Until then, echo a low-confidence passthrough so the UI can be built end to end.
  const response: InterpretResponse = {
    value: null,
    confidence: 0,
    needsClarification: true,
    intent: 'unknown',
  }
  return Response.json(response)
}
