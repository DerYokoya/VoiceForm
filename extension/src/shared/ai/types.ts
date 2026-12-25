import type { SerializableField } from '../browser/forms'

/**
 * Interpretation layer types (spec §6, Phase 4).
 *
 * Every user utterance — spoken transcript or typed text — is turned into an
 * Interpretation before anything touches the form. The shape mirrors the strict
 * JSON schema the LLM is asked to return, so the local fallback and the model
 * path produce the same thing and the same deterministic post-processing runs
 * on both.
 */

export type AssistantCommand =
  | 'go_back'
  | 'goto'
  | 'skip'
  | 'repeat'
  | 'explain'
  | 'list_options'
  | 'next'
  | 'cancel'

export type InterpretationIntent = 'answer' | 'correction' | 'command' | 'unknown'

/** An answer the user gave for a *different* field in the same utterance. */
export interface AdditionalFieldAnswer {
  key: string
  value: string
}

export interface Interpretation {
  intent: InterpretationIntent
  /** Normalized value for 'answer'/'correction' (single-value fields). */
  value: string | null
  /** Normalized option values for multi-value fields (checkbox groups). */
  values?: string[]
  /** 0..1. Below CONFIDENCE_THRESHOLD the controller asks instead of guessing. */
  confidence: number
  /** True when the controller should ask a clarifying question, never guess. */
  needsClarification: boolean
  command?: AssistantCommand
  /** Target field key for the 'goto' command ("go to email"). */
  commandTarget?: string
  /** Suggested clarifying question to speak when needsClarification is set. */
  clarification?: string
  /** Simplified explanation, used by the 'explain' command and confused utterances. */
  explanation?: string
  /** Answers for other form fields found in the same utterance. */
  additionalFields?: AdditionalFieldAnswer[]
}

/** Minimum context sent to the interpreter: the current field plus field list. */
export interface InterpretRequest {
  utterance: string
  field: SerializableField
  fields: SerializableField[]
}

/** Anything that can turn a request into a raw Interpretation (LLM or test fake). */
export type LlmClient = (req: InterpretRequest) => Promise<Partial<Interpretation>>

export type InterpretationSource = 'llm' | 'local' | 'fallback'

export interface InterpretOptions {
  /** Reports the interpreter used for an answer. Local commands do not change the mode. */
  onSource?: (source: InterpretationSource) => void
  /** All fields of the form, for multi-field extraction. Defaults to [field]. */
  fields?: SerializableField[]
  /** Override the configured client; pass null to force the local interpreter. */
  client?: LlmClient | null
}

/** Below this, an answer is treated as needing clarification. */
export const CONFIDENCE_THRESHOLD = 0.6
