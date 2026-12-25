import { describe, expect, it, vi } from 'vitest'
import { interpretUtterance } from './interpret'
import type { SerializableField } from '../browser/forms'

const field: SerializableField = { key: 'name', kind: 'text', label: 'Name', required: true, options: [] }

describe('interpretation source', () => {
  it('reports a successful model response', async () => {
    const onSource = vi.fn()
    await interpretUtterance('Alex Morgan', field, {
      client: async () => ({ intent: 'answer', value: 'Alex Morgan', confidence: 1, needsClarification: false }),
      onSource,
    })
    expect(onSource).toHaveBeenCalledWith('llm')
  })

  it('reports local mode or fallback when the model is unavailable', async () => {
    const onSource = vi.fn()
    await interpretUtterance('Alex Morgan', field, { client: null, onSource })
    expect(onSource).toHaveBeenLastCalledWith('local')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await interpretUtterance('Alex Morgan', field, { client: async () => { throw new Error('offline') }, onSource })
      expect(onSource).toHaveBeenLastCalledWith('fallback')
    } finally { vi.restoreAllMocks() }
  })

  it('leaves the status unchanged for local commands', async () => {
    const onSource = vi.fn()
    await interpretUtterance('skip', field, { client: async () => { throw new Error('unexpected call') }, onSource })
    expect(onSource).not.toHaveBeenCalled()
  })
})
