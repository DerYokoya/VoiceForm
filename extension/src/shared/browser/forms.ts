export type FieldKind =
  | 'text'
  | 'email'
  | 'tel'
  | 'date'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'textarea'

export interface FieldOption {
  value: string
  label: string
}

/**
 * Internal field model shared by all layers.
 * `element` exists only inside the content script; it is stripped
 * before anything crosses the message boundary.
 */
export interface FormField {
  /** Stable key within its form, e.g. "full-name" or "f0:employment". */
  key: string
  kind: FieldKind
  /** Human-readable label (label tag, aria-label, placeholder, or fallback). */
  label: string
  /** Radio/checkbox group name or fieldset legend context. */
  group?: string
  name?: string
  required: boolean
  options: FieldOption[]
  placeholder?: string
  description?: string
  element?: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
}

export interface DetectedForm {
  id: string
  action?: string
  fields: FormField[]
}

/** Wire format sent between content script and extension UI. */
export type SerializableField = Omit<FormField, 'element'>
export type SerializableForm = Omit<DetectedForm, 'fields'> & { fields: SerializableField[] }

export function serializeForm(form: DetectedForm): SerializableForm {
  return {
    ...form,
    fields: form.fields.map(({ element: _el, ...rest }) => rest),
  }
}
