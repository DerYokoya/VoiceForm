import type { SerializableField, SerializableForm } from '../browser/forms'
import type { Event } from './machine'

/**
 * Form-completion session (spec §4.7, §5.3).
 *
 * Owns everything that belongs to one run of the assistant: the detected form,
 * which fields are answered or skipped, and where we are in the list. It also
 * owns the pause flag and any state-machine events that arrived while paused.
 *
 * Pure and framework-free so the lifecycle can be unit-tested. The conversation
 * state machine (machine.ts) decides *what happens next*; this decides *whether
 * the session is currently running* and holds the data that must be wiped when
 * the session ends (privacy: no answers are kept after finish, cancel or clear).
 *
 * Lifecycle:
 *
 *   inactive --start--> active <--pause/resume--> paused
 *                         |                         |
 *                         +--cancel / complete------+--> cancelled | completed
 *   any status --clear--> inactive
 *
 * `cancel` and `complete` discard the session data immediately; `clear` also
 * resets the status so the next `start` begins from a blank slate.
 */

export type SessionStatus = 'inactive' | 'active' | 'paused' | 'cancelled' | 'completed'

export interface SessionProgress {
  done: number
  total: number
}

/** Signature of a field's option list — changes mean dependent answers may be stale. */
function optionsKey(f: SerializableField): string {
  return f.options.map((o) => `${o.value}${o.label}`).join('')
}

export class SessionManager {
  private _status: SessionStatus = 'inactive'
  private _form: SerializableForm | null = null
  private _fields: SerializableField[] = []
  private filled = new Set<string>()
  private skipped = new Set<string>()
  /** Answers volunteered early for later fields (multi-field utterances). */
  private extras = new Map<string, string>()
  private index = 0
  private deferred: Event[] = []

  // ---- lifecycle ---------------------------------------------------------

  get status(): SessionStatus {
    return this._status
  }

  /** True while a session is running, whether or not it is paused. */
  get isActive(): boolean {
    return this._status === 'active' || this._status === 'paused'
  }

  get isPaused(): boolean {
    return this._status === 'paused'
  }

  /** Begin a session for a detected form. Replaces any session already in progress. */
  start(form: SerializableForm, existingKeys: readonly string[] = []): void {
    this.wipe()
    this._form = form
    this._fields = form.fields
    const keys = new Set(form.fields.map((field) => field.key))
    this.filled = new Set(existingKeys.filter((key) => keys.has(key)))
    this._status = 'active'
  }

  /** active -> paused. Returns false (no change) from any other status. */
  pause(): boolean {
    if (this._status !== 'active') return false
    this._status = 'paused'
    return true
  }

  /** paused -> active. Returns false (no change) from any other status. */
  resume(): boolean {
    if (this._status !== 'paused') return false
    this._status = 'active'
    return true
  }

  /** End the session at the user's request. Discards session data. */
  cancel(): boolean {
    if (!this.isActive) return false
    this.wipe()
    this._status = 'cancelled'
    return true
  }

  /** End the session after a successful submission. Discards session data. */
  complete(): boolean {
    if (!this.isActive) return false
    this.wipe()
    this._status = 'completed'
    return true
  }

  /** Discard everything and return to `inactive`, from any status. */
  clear(): void {
    this.wipe()
    this._status = 'inactive'
  }

  /** True if the manager still holds form data (i.e. there is something to clear). */
  get hasData(): boolean {
    return (
      this._form !== null ||
      this.filled.size > 0 ||
      this.skipped.size > 0 ||
      this.extras.size > 0 ||
      this.deferred.length > 0
    )
  }

  private wipe() {
    this._form = null
    this._fields = []
    this.filled = new Set()
    this.skipped = new Set()
    this.extras = new Map()
    this.index = 0
    this.deferred = []
  }

  // ---- events that arrive while paused ----------------------------------

  /** Hold a state-machine event until the session resumes. */
  defer(event: Event): void {
    this.deferred.push(event)
  }

  /** Take (and empty) the deferred events, oldest first. */
  takeDeferred(): Event[] {
    const events = this.deferred
    this.deferred = []
    return events
  }

  // ---- form + field tracking --------------------------------------------

  get form(): SerializableForm | null {
    return this._form
  }

  get formId(): string {
    return this._form?.id ?? ''
  }

  get fields(): readonly SerializableField[] {
    return this._fields
  }

  get progress(): SessionProgress {
    return { done: this.filled.size + this.skipped.size, total: this._fields.length }
  }

  /**
   * Replace the field list mid-session (e.g. dependent options changed after a
   * fill). Progress is tracked by key, so filled/skipped answers survive as
   * long as the keys are stable — EXCEPT a field whose option list changed
   * (province options rebuilt after picking a country): its previous answer may
   * no longer be valid, so it is un-marked and the cursor moves back to the
   * earliest such field.
   */
  refreshFields(fields: SerializableField[]): void {
    if (!this.isActive) return
    const prevByKey = new Map(this._fields.map((f) => [f.key, f]))
    let earliestDirty = -1
    fields.forEach((f, i) => {
      const prev = prevByKey.get(f.key)
      if (prev && optionsKey(prev) !== optionsKey(f)) {
        this.filled.delete(f.key)
        this.skipped.delete(f.key)
        this.extras.delete(f.key)
        if (earliestDirty < 0 || i < earliestDirty) earliestDirty = i
      }
    })
    this._fields = fields
    const keys = new Set(fields.map((f) => f.key))
    for (const key of [...this.extras.keys()]) {
      if (!keys.has(key)) this.extras.delete(key)
    }
    if (this.index > fields.length) this.index = fields.length
    if (earliestDirty >= 0 && earliestDirty < this.index) this.index = earliestDirty
  }

  /** The next field that is neither filled nor skipped, or null when all are handled. */
  nextField(): SerializableField | null {
    while (this.index < this._fields.length) {
      const f = this._fields[this.index]
      if (!this.filled.has(f.key) && !this.skipped.has(f.key)) return f
      this.index++
    }
    return null
  }

  /**
   * Store an answer the user gave ahead of time for a later field
   * ("Montreal, Quebec, Canada" while answering the city). First write wins.
   */
  captureExtra(key: string, value: string): void {
    if (!this.extras.has(key)) this.extras.set(key, value)
  }

  /** Take (and forget) a captured extra answer for `key`, if any. */
  takeExtra(key: string): string | undefined {
    const v = this.extras.get(key)
    if (v !== undefined) this.extras.delete(key)
    return v
  }

  markFilled(key: string): void {
    this.filled.add(key)
  }

  /** Move the cursor past a field that was just answered. Never moves it backwards. */
  advancePast(key: string): void {
    const i = this._fields.findIndex((f) => f.key === key)
    if (i >= this.index) this.index = i + 1
  }

  /** Skip the field at the cursor. The caller is responsible for refusing required fields. */
  skip(key: string): void {
    this.skipped.add(key)
    this.index++
  }

  /**
   * Jump straight back to a specific field (pre-submission fix). Clears its
   * filled/skipped marks so it is asked again. Returns the field, or null.
   */
  rewindTo(key: string): SerializableField | null {
    const i = this._fields.findIndex((f) => f.key === key)
    if (i < 0) return null
    this.filled.delete(key)
    this.skipped.delete(key)
    this.extras.delete(key)
    this.index = i
    return this._fields[i]
  }

  /**
   * Step back to the most recent answered field and mark it unanswered so it is
   * asked again. Returns that field, or null when there is no earlier answer.
   */
  goBack(): SerializableField | null {
    let i = this.index - 1
    while (i >= 0 && !this.filled.has(this._fields[i].key)) i--
    if (i < 0) return null
    const field = this._fields[i]
    this.filled.delete(field.key)
    this.index = i
    return field
  }
}
