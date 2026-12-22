import type { InterpretRequest } from './types'

/**
 * Prompt + strict JSON schema for the LLM interpretation path (spec §6).
 * The same schema is enforced server-side in server/api/interpret.ts — keep
 * the two in sync. Only the minimum context is sent: the current field's
 * metadata, a compact list of the other fields (needed for multi-field
 * extraction), and the user's utterance.
 */

export const INTERPRET_JSON_SCHEMA = {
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
          properties: {
            key: { type: 'string' },
            value: { type: 'string' },
          },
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
- Never invent data. If a value for another field is clearly present in the utterance, add it to additionalFields using that field's key. Do not guess missing parts.
- confidence reflects how sure you are; below 0.6 you must set needsClarification true and write a short spoken clarifying question in "clarification".
- For "explain" or confused users, write a one-sentence plain-language explanation of the field in "explanation".
- Respond ONLY with JSON matching the schema.`

/** Build the user-turn prompt containing only the minimum context. */
export function buildInterpretPrompt(req: InterpretRequest): string {
  const field = {
    key: req.field.key,
    label: req.field.label,
    kind: req.field.kind,
    required: req.field.required,
    options: req.field.options,
    description: req.field.description ?? null,
  }
  const others = req.fields
    .filter((f) => f.key !== req.field.key)
    .map((f) => ({ key: f.key, label: f.label, kind: f.kind }))

  return JSON.stringify({
    system: SYSTEM_PROMPT,
    currentField: field,
    otherFields: others,
    utterance: req.utterance,
  })
}
