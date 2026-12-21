import { describe, expect, it } from 'vitest'
import type { SerializableField, SerializableForm } from '../browser/forms'
import { SessionManager } from './session'

function field(key: string, required = false): SerializableField {
  return { key, kind: 'text', label: key, required, options: [] }
}

function makeForm(keys = ['name', 'email', 'phone']): SerializableForm {
  return { id: 'contact', fields: keys.map((k) => field(k)) }
}

function started(form = makeForm()): SessionManager {
  const s = new SessionManager()
  s.start(form)
  return s
}

describe('start', () => {
  it('begins inactive with no data', () => {
    const s = new SessionManager()
    expect(s.status).toBe('inactive')
    expect(s.isActive).toBe(false)
    expect(s.hasData).toBe(false)
    expect(s.form).toBeNull()
    expect(s.formId).toBe('')
    expect(s.nextField()).toBeNull()
    expect(s.progress).toEqual({ done: 0, total: 0 })
  })

  it('becomes active and exposes the form', () => {
    const s = started()
    expect(s.status).toBe('active')
    expect(s.isActive).toBe(true)
    expect(s.isPaused).toBe(false)
    expect(s.formId).toBe('contact')
    expect(s.fields.map((f) => f.key)).toEqual(['name', 'email', 'phone'])
    expect(s.progress).toEqual({ done: 0, total: 3 })
  })

  it('starting again replaces the previous session completely', () => {
    const s = started()
    s.markFilled('name')
    s.skip('email')
    s.pause()
    s.defer('SPEECH_DONE')

    s.start(makeForm(['a', 'b']))
    expect(s.status).toBe('active')
    expect(s.progress).toEqual({ done: 0, total: 2 })
    expect(s.nextField()?.key).toBe('a')
    expect(s.takeDeferred()).toEqual([])
  })
})

describe('pause and resume', () => {
  it('pauses an active session and resumes it', () => {
    const s = started()
    expect(s.pause()).toBe(true)
    expect(s.status).toBe('paused')
    expect(s.isPaused).toBe(true)
    expect(s.isActive).toBe(true) // paused is still a live session

    expect(s.resume()).toBe(true)
    expect(s.status).toBe('active')
    expect(s.isPaused).toBe(false)
  })

  it('keeps answers and position across a pause', () => {
    const s = started()
    s.markFilled('name')
    s.advancePast('name')
    s.pause()
    s.resume()
    expect(s.progress).toEqual({ done: 1, total: 3 })
    expect(s.nextField()?.key).toBe('email')
  })

  it('rejects pause when not active (inactive, already paused, ended)', () => {
    const fresh = new SessionManager()
    expect(fresh.pause()).toBe(false)
    expect(fresh.status).toBe('inactive')

    const paused = started()
    paused.pause()
    expect(paused.pause()).toBe(false)
    expect(paused.status).toBe('paused')

    const cancelled = started()
    cancelled.cancel()
    expect(cancelled.pause()).toBe(false)
    expect(cancelled.status).toBe('cancelled')

    const completed = started()
    completed.complete()
    expect(completed.pause()).toBe(false)
    expect(completed.status).toBe('completed')
  })

  it('rejects resume unless paused', () => {
    const fresh = new SessionManager()
    expect(fresh.resume()).toBe(false)
    expect(fresh.status).toBe('inactive')

    const active = started()
    expect(active.resume()).toBe(false)
    expect(active.status).toBe('active')

    const cancelled = started()
    cancelled.cancel()
    expect(cancelled.resume()).toBe(false)
    expect(cancelled.status).toBe('cancelled')
  })

  it('can pause and resume repeatedly', () => {
    const s = started()
    for (let i = 0; i < 3; i++) {
      expect(s.pause()).toBe(true)
      expect(s.resume()).toBe(true)
    }
    expect(s.status).toBe('active')
  })
})

describe('events deferred while paused', () => {
  it('returns deferred events oldest first and then empties the queue', () => {
    const s = started()
    s.pause()
    s.defer('SPEECH_DONE')
    s.defer('USER_RESPONSE')
    expect(s.takeDeferred()).toEqual(['SPEECH_DONE', 'USER_RESPONSE'])
    expect(s.takeDeferred()).toEqual([])
  })

  it('discards deferred events on cancel, complete and clear', () => {
    for (const end of ['cancel', 'complete', 'clear'] as const) {
      const s = started()
      s.pause()
      s.defer('SPEECH_DONE')
      s[end]()
      expect(s.takeDeferred(), end).toEqual([])
    }
  })
})

describe('cancel', () => {
  it('ends an active session and discards its data', () => {
    const s = started()
    s.markFilled('name')
    expect(s.cancel()).toBe(true)
    expect(s.status).toBe('cancelled')
    expect(s.isActive).toBe(false)
    expect(s.hasData).toBe(false)
    expect(s.form).toBeNull()
    expect(s.fields).toHaveLength(0)
    expect(s.progress).toEqual({ done: 0, total: 0 })
    expect(s.nextField()).toBeNull()
  })

  it('can cancel while paused', () => {
    const s = started()
    s.pause()
    expect(s.cancel()).toBe(true)
    expect(s.status).toBe('cancelled')
    expect(s.isPaused).toBe(false)
  })

  it('is rejected when there is no running session', () => {
    const fresh = new SessionManager()
    expect(fresh.cancel()).toBe(false)
    expect(fresh.status).toBe('inactive')

    const done = started()
    done.complete()
    expect(done.cancel()).toBe(false)
    expect(done.status).toBe('completed') // a finished session is not rewritten as cancelled

    const again = started()
    again.cancel()
    expect(again.cancel()).toBe(false)
  })
})

describe('complete', () => {
  it('ends an active session and discards its data', () => {
    const s = started()
    s.markFilled('name')
    expect(s.complete()).toBe(true)
    expect(s.status).toBe('completed')
    expect(s.hasData).toBe(false)
    expect(s.formId).toBe('')
  })

  it('is rejected when there is no running session', () => {
    expect(new SessionManager().complete()).toBe(false)
    const s = started()
    s.cancel()
    expect(s.complete()).toBe(false)
    expect(s.status).toBe('cancelled')
  })
})

describe('clear', () => {
  it('wipes an active session and returns to inactive', () => {
    const s = started()
    s.markFilled('name')
    s.skip('email')
    s.clear()
    expect(s.status).toBe('inactive')
    expect(s.hasData).toBe(false)
    expect(s.progress).toEqual({ done: 0, total: 0 })
    expect(s.nextField()).toBeNull()
  })

  it.each(['pause', 'cancel', 'complete'] as const)('works after %s', (before) => {
    const s = started()
    s[before]()
    s.clear()
    expect(s.status).toBe('inactive')
  })

  it('is safe to call on an empty session and more than once', () => {
    const s = new SessionManager()
    s.clear()
    s.clear()
    expect(s.status).toBe('inactive')
  })

  it('allows a clean start afterwards with nothing carried over', () => {
    const s = started()
    s.markFilled('name')
    s.skip('email')
    s.clear()
    s.start(makeForm())
    expect(s.progress).toEqual({ done: 0, total: 3 })
    expect(s.nextField()?.key).toBe('name')
  })
})

describe('field tracking', () => {
  it('walks fields in order as they are answered', () => {
    const s = started()
    expect(s.nextField()?.key).toBe('name')
    s.markFilled('name')
    s.advancePast('name')
    expect(s.nextField()?.key).toBe('email')
    s.markFilled('email')
    s.advancePast('email')
    expect(s.nextField()?.key).toBe('phone')
    s.markFilled('phone')
    s.advancePast('phone')
    expect(s.nextField()).toBeNull()
    expect(s.progress).toEqual({ done: 3, total: 3 })
  })

  it('nextField skips anything already filled or skipped', () => {
    const s = started()
    s.markFilled('name')
    s.skip('name') // cursor moves past index 0
    expect(s.nextField()?.key).toBe('email')
  })

  it('advancePast never moves the cursor backwards', () => {
    const s = started()
    s.markFilled('name')
    s.advancePast('name')
    s.markFilled('email')
    s.advancePast('email') // cursor now 2
    s.advancePast('name') // stale call for an earlier field
    expect(s.nextField()?.key).toBe('phone')
  })

  it('advancePast ignores an unknown key', () => {
    const s = started()
    s.advancePast('nope')
    expect(s.nextField()?.key).toBe('name')
  })

  it('counts filled and skipped fields in progress', () => {
    const s = started()
    s.markFilled('name')
    s.skip('email')
    expect(s.progress).toEqual({ done: 2, total: 3 })
  })

  it('does not double count a field marked filled twice', () => {
    const s = started()
    s.markFilled('name')
    s.markFilled('name')
    expect(s.progress.done).toBe(1)
  })
})

describe('goBack', () => {
  it('re-opens the most recent answered field', () => {
    const s = started()
    for (const k of ['name', 'email']) {
      s.markFilled(k)
      s.advancePast(k)
    }
    expect(s.nextField()?.key).toBe('phone')

    expect(s.goBack()?.key).toBe('email')
    expect(s.nextField()?.key).toBe('email')
    expect(s.progress).toEqual({ done: 1, total: 3 })
  })

  it('can step back repeatedly to the start', () => {
    const s = started()
    for (const k of ['name', 'email']) {
      s.markFilled(k)
      s.advancePast(k)
    }
    expect(s.goBack()?.key).toBe('email')
    expect(s.goBack()?.key).toBe('name')
    expect(s.nextField()?.key).toBe('name')
  })

  it('returns null and changes nothing when there is no earlier answer', () => {
    const s = started()
    expect(s.goBack()).toBeNull()
    expect(s.nextField()?.key).toBe('name')
    expect(s.progress.done).toBe(0)
  })

  it('steps over skipped fields to the last answered one', () => {
    const s = started()
    s.markFilled('name')
    s.advancePast('name')
    s.skip('email') // skipped, not answered
    expect(s.nextField()?.key).toBe('phone')
    expect(s.goBack()?.key).toBe('name')
  })
})

describe('refreshFields (dependent options)', () => {
  it('replaces field metadata while keeping progress by key', () => {
    const s = started()
    s.markFilled('name')
    s.advancePast('name')

    const updated = makeForm(['name', 'email', 'phone']).fields.map((f) => ({
      ...f,
      options: f.key === 'email' ? [{ value: 'a@b.c', label: 'A@B.C' }] : f.options,
    }))
    s.refreshFields(updated)

    expect(s.fields[1].options).toHaveLength(1)
    expect(s.progress).toEqual({ done: 1, total: 3 })
    expect(s.nextField()?.key).toBe('email')
  })

  it('drops extras for fields that disappeared', () => {
    const s = started(makeForm(['name', 'email', 'phone', 'extra']))
    s.captureExtra('extra', 'x')
    s.captureExtra('email', 'e@x.com')
    s.refreshFields(makeForm(['name', 'email', 'phone']).fields)
    expect(s.takeExtra('extra')).toBeUndefined()
    expect(s.takeExtra('email')).toBe('e@x.com')
  })

  it('re-asks a field whose options changed (dependent field)', () => {
    const opts = (values: string[]) => values.map((v) => ({ value: v, label: v }))
    const province = (values: string[]) => ({ ...field('province'), kind: 'select' as const, options: opts(values) })
    const s = new SessionManager()
    s.start({ id: 'f', fields: [field('country'), province(['QC', 'ON']), field('notes')] })
    for (const k of ['country', 'province', 'notes']) {
      s.markFilled(k)
      s.advancePast(k)
    }
    expect(s.nextField()).toBeNull()

    // Changing the country rebuilds the province options — the old answer is stale.
    s.refreshFields([field('country'), province(['England', 'Scotland']), field('notes')])
    expect(s.nextField()?.key).toBe('province')
    expect(s.progress.done).toBe(2)
  })

  it('is a no-op when inactive', () => {
    const s = new SessionManager()
    s.refreshFields(makeForm().fields)
    expect(s.fields).toHaveLength(0)
  })
})

describe('rewindTo (pre-submission fix)', () => {
  it('jumps back to a field and clears its marks', () => {
    const s = started()
    s.markFilled('name')
    s.advancePast('name')
    s.markFilled('email')
    s.advancePast('email')
    expect(s.nextField()?.key).toBe('phone')

    const f = s.rewindTo('email')
    expect(f?.key).toBe('email')
    expect(s.progress.done).toBe(1) // only name still counts
    expect(s.nextField()?.key).toBe('email')
  })

  it('also clears a skip mark and drops a captured extra', () => {
    const s = started()
    s.skip('name')
    s.captureExtra('name', 'x')
    s.rewindTo('name')
    expect(s.nextField()?.key).toBe('name')
    expect(s.takeExtra('name')).toBeUndefined()
  })

  it('returns null for unknown keys', () => {
    const s = started()
    expect(s.rewindTo('nope')).toBeNull()
  })
})
