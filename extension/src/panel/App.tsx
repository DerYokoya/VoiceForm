import { useCallback, useEffect, useState } from 'react'
import type { SerializableField, SerializableForm } from '../shared/browser/forms'
import type { FillResult, FillValue } from '../shared/browser/fill'

export default function App() {
  const [forms, setForms] = useState<SerializableForm[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Record<string, FillResult>>({})

  const send = useCallback(<T,>(message: object): Promise<T> => {
    return new Promise((resolve, reject) => {
      chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        if (!tab?.id) return reject(new Error('No active tab'))
        chrome.tabs.sendMessage(tab.id, message, (response) => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message))
          resolve(response as T)
        })
      })
    })
  }, [])

  const refresh = useCallback(() => {
    setError(null)
    send<SerializableForm[] | { error: string }>({ type: 'GET_FORMS' })
      .then((res) => {
        if (Array.isArray(res)) setForms(res)
        else setError(res.error)
      })
      .catch((e) => setError(String(e)))
  }, [send])

  useEffect(refresh, [refresh])

  const fill = (formId: string, field: SerializableField) => {
    let value: FillValue = drafts[field.key] ?? ''
    if (field.kind === 'checkbox') value = value ? [value] : []
    send<FillResult>({ type: 'FILL_FIELD', formId, fieldKey: field.key, value }).then((res) => {
      setResults((r) => ({ ...r, [field.key]: res }))
      refresh()
    })
  }

  return (
    <main className="min-h-screen bg-gray-50 p-4 text-gray-900">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Voice-First Form Assistant</h1>
        <button onClick={refresh} className="rounded bg-blue-600 px-2 py-1 text-xs text-white">
          Rescan
        </button>
      </div>
      <p className="mt-1 text-sm text-gray-600">Phase 1: detection and manual fill debug UI.</p>

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {forms?.map((form) => (
        <section key={form.id} className="mt-4">
          <h2 className="text-sm font-medium text-gray-700">
            Form: {form.id} ({form.fields.length} fields)
          </h2>
          <ul className="mt-2 space-y-3">
            {form.fields.map((f) => (
              <li key={f.key} className="rounded border border-gray-200 bg-white p-2 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{f.label}</span>
                  <span className="text-xs text-gray-500">
                    {f.kind}
                    {f.required ? ' · required' : ''}
                  </span>
                </div>
                {f.options.length > 0 && (
                  <div className="mt-1 text-xs text-gray-500">
                    options: {f.options.map((o) => o.label).join(', ')}
                  </div>
                )}
                <div className="mt-2 flex gap-2">
                  {(f.kind === 'select' || f.kind === 'radio' || f.kind === 'checkbox') &&
                  f.options.length > 0 ? (
                    <select
                      aria-label={`Value for ${f.label}`}
                      className="flex-1 rounded border px-1 py-1 text-xs"
                      value={drafts[f.key] ?? ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                    >
                      <option value="">— pick —</option>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label={`Value for ${f.label}`}
                      className="flex-1 rounded border px-1 py-1 text-xs"
                      placeholder={f.placeholder ?? 'value'}
                      value={drafts[f.key] ?? ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [f.key]: e.target.value }))}
                    />
                  )}
                  <button
                    onClick={() => fill(form.id, f)}
                    className="rounded bg-gray-800 px-2 py-1 text-xs text-white"
                  >
                    Fill
                  </button>
                </div>
                {results[f.key] && (
                  <p
                    role="status"
                    className={`mt-1 text-xs ${results[f.key].ok ? 'text-green-700' : 'text-red-700'}`}
                  >
                    {results[f.key].ok
                      ? `Filled → "${results[f.key].actual}"`
                      : `Failed: ${results[f.key].error}`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
