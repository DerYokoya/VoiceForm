import { useEffect, useState } from 'react'
import { detectForms, type DetectedForm } from '../shared/browser/detect'

export default function App() {
  const [forms, setForms] = useState<DetectedForm[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (!tab.id) throw new Error('No active tab')
        return chrome.tabs.sendMessage(tab.id, { type: 'GET_FORMS' })
      })
      .then((response: DetectedForm[] | { error: string }) => {
        if (Array.isArray(response)) setForms(response)
        else setError(response.error)
      })
      .catch((e) => setError(String(e)))
  }, [])

  return (
    <main className="min-h-screen bg-gray-50 p-4 text-gray-900">
      <h1 className="text-lg font-semibold">Voice-First Form Assistant</h1>
      <p className="mt-2 text-sm text-gray-600">Phase 0 scaffold. Form detection is next.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {forms && (
        <ul className="mt-4 space-y-1 text-sm">
          {forms.map((form) => (
            <li key={form.id}>
              {form.id}: {form.fields.length} fields
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
