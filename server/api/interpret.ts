// Vercel serverless function: POST /api/interpret
// Keeps the LLM API key out of the extension bundle.
//
// Provider-agnostic: any OpenAI-compatible chat-completions endpoint works.
// Env vars (set in the Vercel dashboard, never in the repo):
//   LLM_API_KEY    required
//   LLM_BASE_URL   default https://api.openai.com/v1
//   LLM_MODEL      default gpt-4o-mini
//
// Request:  { utterance, field, fields }  — minimum context only.
// Response: the Interpretation JSON (same shape as extension/src/shared/ai/types.ts).

interface FieldOption {
  value: string
  label: string
}

interface FieldMeta {
  key: string
  label: string
  kind: string
  required?: boolean
  options?: FieldOption[]
  description?: string
}

interface InterpretRequest {
  utterance: string
  field: FieldMeta
  fields?: FieldMeta[]
}

// Strict JSON schema — mirror of INTERPRET_JSON_SCHEMA in
// extension/src/shared/ai/prompt.ts. Keep the two in sync.
const RESPONSE_SCHEMA = {
  name: 'utterance_interpretation',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'intent',
      'value',
      'confidence',
      'needsClarification',
      'command',
      'commandTarget',
      'clarification',
      'explanation',
      'additionalFields',
    ],
    properties: {
      intent: { type: 'string', enum: ['answer', 'correction', 'command', 'unknown'] },
      value: { type: ['string', 'null'] },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
      needsClarification: { type: 'boolean' },
      command: {
        type: ['string', 'null'],
        enum: ['go_back', 'skip', 'repeat', 'explain', 'list_options', 'next', 'cancel', 'goto', null],
      },
      commandTarget: { type: ['string', 'null'] },
      clarification: { type: ['string', 'null'] },
      explanation: { type: ['string', 'null'] },
      additionalFields: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['key', 'value'],
          properties: { key: { type: 'string' }, value: { type: 'string' } },
        },
      },
    },
  },
} as const

const SYSTEM_PROMPT = `You interpret a single utterance from a user filling out a web form by voice.
The user may have speech-recognition errors, fillers ("um", "so"), or speak values loosely.

Rules:
- intent "answer": the utterance answers the current field. Put the raw interpreted value in "value".
- intent "correction": the user is fixing a previous answer ("actually I meant ..."). Same handling as answer.
- intent "command": a navigation request. Set "command" to one of: go_back, skip, repeat, explain, list_options, next, cancel, goto. For "goto" ("go to email", "jump to the phone field"), set "commandTarget" to the matching field's key from otherFields.
- intent "unknown": gibberish, off-topic, or too ambiguous to use. Set needsClarification true.
- For option fields, prefer the exact option label/value when one clearly matches.
- Normalize spoken formats: dates to YYYY-MM-DD, spoken emails ("dory at example dot com") to real emails, spoken phone numbers to digits.
- Never invent data. If a value for another field is clearly present in the utterance, add it to additionalFields using that field's key. Do not guess missing parts.
- confidence reflects how sure you are; below 0.6 you must set needsClarification true and write a short spoken clarifying question in "clarification".
- For "explain" or confused users, write a one-sentence plain-language explanation of the field in "explanation".
- Respond ONLY with JSON matching the schema.`

// The standalone Vercel web handler below dispatches POST requests here.
export async function POST(req: Request): Promise<Response> {
  const apiKey = process.env.LLM_API_KEY
  if (!apiKey) {
    // No provider configured: tell the client to use its local interpreter.
    return Response.json({ error: 'LLM not configured' }, { status: 501 })
  }

  let body: InterpretRequest
  try {
    body = (await req.json()) as InterpretRequest
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  if (!body.utterance || !body.field) {
    return Response.json({ error: 'Missing utterance or field' }, { status: 400 })
  }

  const baseUrl = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')
  const model = process.env.LLM_MODEL ?? 'gpt-4o-mini'

  const others = (body.fields ?? [])
    .filter((f) => f.key !== body.field.key)
    .map((f) => ({ key: f.key, label: f.label, kind: f.kind }))

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: JSON.stringify({
              currentField: body.field,
              otherFields: others,
              utterance: body.utterance,
            }),
          },
        ],
        response_format: { type: 'json_schema', json_schema: RESPONSE_SCHEMA },
        temperature: 0,
      }),
    })

    if (!upstream.ok) {
      const detail = await upstream.text()
      return Response.json({ error: `LLM upstream ${upstream.status}: ${detail.slice(0, 300)}` }, { status: 502 })
    }

    const data = (await upstream.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const content = data.choices?.[0]?.message?.content
    if (!content) return Response.json({ error: 'Empty LLM response' }, { status: 502 })

    const parsed: unknown = JSON.parse(content)
    return Response.json(parsed)
  } catch (e) {
    return Response.json({ error: `Interpretation failed: ${String(e)}` }, { status: 500 })
  }
}

// Vercel's standalone Web Standard entry point. GET provides a route check
// without making a model request.
export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method === 'GET') return Response.json({ ok: true, route: 'interpret' })
    if (req.method === 'POST') return POST(req)
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: { Allow: 'GET, POST' } })
  },
}
