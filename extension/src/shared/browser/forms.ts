export interface FormField {
  id: string
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  kind: 'text' | 'email' | 'tel' | 'date' | 'select' | 'radio' | 'checkbox' | 'textarea'
  label: string
  type: string
  required: boolean
  options: { value: string; label: string }[]
  placeholder?: string
  description?: string
}

export interface DetectedForm {
  id: string
  action?: string
  fields: FormField[]
}
