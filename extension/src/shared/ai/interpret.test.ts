import { describe, expect, it } from 'vitest'
import type { SerializableField } from '../browser/forms'
import { detectCommand, interpretYesNo, stripCorrectionPrefix } from './commands'
import { interpretLocally, interpretUtterance, normalizeForField, postProcess } from './interpret'
import { parseSpokenDate } from './normalize'
import { matchOptions } from './options'
import type { Interpretation } from './types'

/**
 * Table-driven tests for the interpretation layer (Phase 4), including
 * ambiguous and noisy utterances. The local interpreter is fully
 * deterministic, so these run without network or API keys.
 */

function field(partial: Partial<SerializableField> & { key: string }): SerializableField {
  return { kind: 'text', label: partial.key, required: false, options: [], ...partial }
}

const NAME = field({ key: 'name', label: 'Full name', kind: 'text', required: true })
const EMAIL = field({ key: 'email', label: 'Email address', kind: 'email', required: true })
const PHONE = field({ key: 'phone', label: 'Phone number', kind: 'tel' })
const DOB = field({ key: 'dob', label: 'Date of birth', kind: 'date', required: true })
const COUNTRY = field({
  key: 'country',
  label: 'Country',
  kind: 'select',
  required: true,
  options: [
    { value: '', label: 'Select a country…' },
    { value: 'CA', label: 'Canada' },
    { value: 'US', label: 'United States' },
    { value: 'GB', label: 'United Kingdom' },
    { value: 'FR', label: 'France' },
  ],
})
const PROVINCE = field({
  key: 'province',
  label: 'Province or state',
  kind: 'select',
  required: true,
  options: [
    { value: '', label: 'Select a province…' },
    { value: 'QC', label: 'Quebec' },
    { value: 'ON', label: 'Ontario' },
    { value: 'BC', label: 'British Columbia' },
    { value: 'AB', label: 'Alberta' },
  ],
})
const EMPLOYMENT = field({
  key: 'employment',
  label: 'Employment status',
  kind: 'radio',
  options: [
    { value: 'employed', label: 'Employed' },
    { value: 'self-employed', label: 'Self-employed' },
    { value: 'student', label: 'Student' },
    { value: 'unemployed', label: 'Unemployed' },
    { value: 'retired', label: 'Retired' },
  ],
})
const INTERESTS = field({
  key: 'interests',
  label: 'Interests',
  kind: 'checkbox',
  options: [
    { value: 'technology', label: 'Technology' },
    { value: 'sports', label: 'Sports' },
    { value: 'music', label: 'Music' },
    { value: 'travel', label: 'Travel' },
    { value: 'cooking', label: 'Cooking' },
  ],
})
const JOB_TYPES = field({
  key: 'job_types',
  label: 'Job types',
  kind: 'checkbox',
  options: [
    { value: 'employed', label: 'Employed' },
    { value: 'self-employed', label: 'Self-employed' },
    { value: 'student', label: 'Student' },
  ],
})
const ALL_FIELDS = [NAME, EMAIL, PHONE, DOB, COUNTRY, PROVINCE, EMPLOYMENT, INTERESTS]

interface Row {
  name: string
  utterance: string
  field: SerializableField
  fields?: SerializableField[]
  expect: Partial<Interpretation>
}

const TABLE: Row[] = [
  // --- commands ---
  { name: 'go back', utterance: 'go back', field: NAME, expect: { intent: 'command', command: 'go_back' } },
  { name: 'previous question', utterance: 'previous question', field: NAME, expect: { intent: 'command', command: 'go_back' } },
  { name: 'skip', utterance: 'skip this', field: PHONE, expect: { intent: 'command', command: 'skip' } },
  { name: 'repeat', utterance: 'repeat that', field: NAME, expect: { intent: 'command', command: 'repeat' } },
  { name: 'list options', utterance: 'what are my options', field: COUNTRY, expect: { intent: 'command', command: 'list_options' } },
  { name: 'explain', utterance: "I don't understand this question", field: DOB, expect: { intent: 'command', command: 'explain' } },
  { name: 'next', utterance: 'next', field: PHONE, expect: { intent: 'command', command: 'next' } },
  { name: 'cancel', utterance: 'cancel', field: NAME, expect: { intent: 'command', command: 'cancel' } },
  { name: 'stop', utterance: 'stop', field: NAME, expect: { intent: 'command', command: 'cancel' } },
  { name: 'goto email', utterance: 'go to email', field: NAME, fields: ALL_FIELDS, expect: { intent: 'command', command: 'goto', commandTarget: 'email' } },
  { name: 'goto province', utterance: 'jump to the province field', field: NAME, fields: ALL_FIELDS, expect: { intent: 'command', command: 'goto', commandTarget: 'province' } },
  { name: 'goto back to', utterance: 'go back to date of birth', field: INTERESTS, fields: ALL_FIELDS, expect: { intent: 'command', command: 'goto', commandTarget: 'dob' } },
  { name: 'goto unknown field', utterance: 'go to the moon', field: NAME, fields: ALL_FIELDS, expect: { needsClarification: true } },

  // --- free text, noisy ---
  { name: 'plain name', utterance: 'Jane Doe', field: NAME, expect: { intent: 'answer', value: 'Jane Doe' } },
  { name: 'filler prefix', utterance: 'um so my name is Jane Doe', field: NAME, expect: { intent: 'answer', value: 'Jane Doe' } },
  { name: 'empty-ish', utterance: '   ', field: NAME, expect: { needsClarification: true } },

  // --- email normalization ---
  { name: 'spoken email', utterance: 'dory at example dot com', field: EMAIL, expect: { intent: 'answer', value: 'dory@example.com' } },
  { name: 'spoken email with prefix', utterance: 'my email is john.smith at gmail dot com', field: EMAIL, expect: { intent: 'answer', value: 'john.smith@gmail.com' } },
  { name: 'typed email', utterance: 'jane@example.org', field: EMAIL, expect: { intent: 'answer', value: 'jane@example.org' } },
  { name: 'bad email', utterance: 'not an email', field: EMAIL, expect: { needsClarification: true, value: null } },
  { name: 'email literal dot in domain', utterance: 'dory at example.com', field: EMAIL, expect: { intent: 'answer', value: 'dory@example.com' } },
  { name: 'email spaced at-sign', utterance: 'dory @ example . com', field: EMAIL, expect: { intent: 'answer', value: 'dory@example.com' } },
  { name: 'email underscore', utterance: 'john underscore smith at example dot com', field: EMAIL, expect: { intent: 'answer', value: 'john_smith@example.com' } },
  { name: 'email dash', utterance: 'mary dash jane at example dot com', field: EMAIL, expect: { intent: 'answer', value: 'mary-jane@example.com' } },
  { name: 'email apostrophe', utterance: "o'brien at example dot com", field: EMAIL, expect: { intent: 'answer', value: "o'brien@example.com" } },
  { name: 'email its-prefix', utterance: "it's dory at example dot com", field: EMAIL, expect: { intent: 'answer', value: 'dory@example.com' } },
  { name: 'email colon prefix', utterance: 'email: dory at example dot com', field: EMAIL, expect: { intent: 'answer', value: 'dory@example.com' } },
  { name: 'email trailing word', utterance: 'dory at example dot com please', field: EMAIL, expect: { intent: 'answer', value: 'dory@example.com' } },
  { name: 'email ambiguous domain asks', utterance: 'dory at mail example dot com', field: EMAIL, expect: { needsClarification: true, value: null } },
  { name: 'email stray a separator', utterance: 'add a gmail.com', field: EMAIL, expect: { intent: 'answer', value: 'add@gmail.com' } },
  { name: 'email stray a with dot com', utterance: 'dory a gmail dot com', field: EMAIL, expect: { intent: 'answer', value: 'dory@gmail.com' } },

  // --- phone normalization ---
  { name: 'spoken phone', utterance: 'five one four five five five zero one zero zero', field: PHONE, expect: { intent: 'answer', value: '5145550100' } },
  { name: 'typed phone', utterance: '+1 514 555 0100', field: PHONE, expect: { intent: 'answer', value: '+15145550100' } },
  { name: 'phone with prefix', utterance: 'my number is five five five one two three four', field: PHONE, expect: { intent: 'answer', value: '5551234' } },

  // --- dates ---
  { name: 'iso date', utterance: '1990-03-03', field: DOB, expect: { intent: 'answer', value: '1990-03-03' } },
  { name: 'spoken month date', utterance: 'March third nineteen ninety', field: DOB, expect: { intent: 'answer', value: '1990-03-03' } },
  { name: 'month name date', utterance: 'march 15 1985', field: DOB, expect: { intent: 'answer', value: '1985-03-15' } },
  { name: 'numeric date', utterance: '03/15/1990', field: DOB, expect: { intent: 'answer', value: '1990-03-15' } },
  { name: 'day-first numeric', utterance: '15/03/1990', field: DOB, expect: { intent: 'answer', value: '1990-03-15' } },
  { name: 'year first date', utterance: '1992 May 5th', field: DOB, expect: { intent: 'answer', value: '1992-05-05' } },
  { name: 'leading filler date', utterance: 'so march 3rd 1990', field: DOB, expect: { intent: 'answer', value: '1990-03-03' } },
  { name: 'numeric date trailing word', utterance: '03/15/1990 clock', field: DOB, expect: { intent: 'answer', value: '1990-03-15' } },
  { name: 'iso date trailing words', utterance: '1990-03-03 born', field: DOB, expect: { intent: 'answer', value: '1990-03-03' } },
  { name: 'ambiguous partial date', utterance: 'the nineteenth', field: DOB, expect: { needsClarification: true, value: null } },
  { name: 'impossible date', utterance: 'February thirtieth two thousand', field: DOB, expect: { needsClarification: true, value: null } },

  // --- option matching ---
  { name: 'country exact', utterance: 'Canada', field: COUNTRY, expect: { intent: 'answer', value: 'CA' } },
  { name: 'country lowercase', utterance: 'canada', field: COUNTRY, expect: { intent: 'answer', value: 'CA' } },
  { name: 'country the-prefix', utterance: 'the United States', field: COUNTRY, expect: { intent: 'answer', value: 'US' } },
  { name: 'country not offered', utterance: 'Germany', field: COUNTRY, expect: { needsClarification: true, value: null } },
  { name: 'radio im-prefix', utterance: "I'm unemployed", field: EMPLOYMENT, expect: { intent: 'answer', value: 'unemployed' } },
  { name: 'radio self employed', utterance: 'self employed', field: EMPLOYMENT, expect: { intent: 'answer', value: 'self-employed' } },
  { name: 'checkbox two', utterance: 'sports and music', field: INTERESTS, expect: { intent: 'answer', values: ['sports', 'music'], value: 'sports, music' } },
  { name: 'checkbox three', utterance: 'technology, cooking and travel', field: INTERESTS, expect: { intent: 'answer', values: ['technology', 'cooking', 'travel'] } },
  { name: 'checkbox single', utterance: 'I like sports', field: INTERESTS, expect: { intent: 'answer', values: ['sports'] } },
  { name: 'checkbox space list', utterance: 'cooking travel music', field: INTERESTS, expect: { intent: 'answer', values: ['cooking', 'travel', 'music'] } },
  { name: 'checkbox mixed and list', utterance: 'cooking Sports and travel', field: INTERESTS, expect: { intent: 'answer', values: ['cooking', 'sports', 'travel'] } },
  { name: 'checkbox two words', utterance: 'travel cooking', field: INTERESTS, expect: { intent: 'answer', values: ['travel', 'cooking'] } },
  { name: 'checkbox subset ambiguous', utterance: 'self employed', field: JOB_TYPES, expect: { needsClarification: true, value: null } },
  { name: 'checkbox subset disjoint', utterance: 'employed student', field: JOB_TYPES, expect: { intent: 'answer', values: ['employed', 'student'] } },

  // --- corrections ---
  { name: 'correction email', utterance: 'actually I meant dory at example dot com', field: EMAIL, expect: { intent: 'correction', value: 'dory@example.com' } },
  { name: 'correction option', utterance: 'no wait, Canada', field: COUNTRY, expect: { intent: 'correction', value: 'CA' } },

  // --- multi-field extraction ---
  {
    name: 'city province country',
    utterance: 'Montreal, Quebec, Canada',
    field: NAME,
    fields: ALL_FIELDS,
    expect: {
      intent: 'answer',
      value: 'Montreal, Quebec, Canada',
    },
  },
]

describe('interpretLocally — utterance table', () => {
  for (const row of TABLE) {
    it(row.name, async () => {
      const interp = interpretLocally(row.utterance, row.field, row.fields ?? [row.field])
      for (const [k, v] of Object.entries(row.expect) as [keyof Interpretation, unknown][]) {
        expect(interp[k], `${row.name}: ${k}`).toEqual(v)
      }
      if (row.expect.needsClarification === undefined) {
        expect(interp.needsClarification, `${row.name}: should not need clarification`).toBe(false)
      }
    })
  }

  it('multi-field utterance extracts province and country without inventing data', () => {
    const interp = interpretLocally('Montreal, Quebec, Canada', NAME, ALL_FIELDS)
    expect(interp.additionalFields).toEqual(
      expect.arrayContaining([
        { key: 'province', value: 'QC' },
        { key: 'country', value: 'CA' },
      ]),
    )
    // No extra was invented for fields the utterance did not mention.
    expect(interp.additionalFields).toHaveLength(2)
  })

  it('does not extract extras when segments match nothing', () => {
    const interp = interpretLocally('Jane Doe, somewhere', NAME, ALL_FIELDS)
    expect(interp.additionalFields ?? []).toHaveLength(0)
  })
})

describe('commands', () => {
  it('detects each command', () => {
    expect(detectCommand('go back')).toBe('go_back')
    expect(detectCommand('skip')).toBe('skip')
    expect(detectCommand('repeat')).toBe('repeat')
    expect(detectCommand('explain this')).toBe('explain')
    expect(detectCommand('list options')).toBe('list_options')
    expect(detectCommand('next')).toBe('next')
    expect(detectCommand('cancel')).toBe('cancel')
    expect(detectCommand('Jane Doe')).toBeNull()
  })

  it('explain produces a simplified explanation', () => {
    const interp = interpretLocally('what does this mean', DOB)
    expect(interp.command).toBe('explain')
    expect(interp.explanation).toMatch(/date of birth/i)
  })

  it('correction prefix strips and flags', () => {
    expect(stripCorrectionPrefix('actually I meant X')).toEqual({ text: 'X', corrected: true })
    expect(stripCorrectionPrefix('hello')).toEqual({ text: 'hello', corrected: false })
  })

  it('yes/no for submission confirmation', () => {
    expect(interpretYesNo('yes submit it')).toBe('confirm')
    expect(interpretYesNo('no wait')).toBe('reject')
    expect(interpretYesNo('banana')).toBe('unclear')
  })
})

describe('normalizeForField + postProcess', () => {
  it('normalizes a spoken date for a date field', () => {
    expect(normalizeForField('March third nineteen ninety', DOB)).toEqual({ value: '1990-03-03' })
  })

  it('rejects values that cannot be normalized', () => {
    expect(normalizeForField('the nineteenth', DOB)).toBeNull()
    expect(normalizeForField('Germany', COUNTRY)).toBeNull()
  })

  it('postProcess runs deterministic validation on LLM output', () => {
    const raw: Partial<Interpretation> = {
      intent: 'answer',
      value: 'dory at example dot com',
      confidence: 0.95,
      needsClarification: false,
    }
    const out = postProcess(raw, EMAIL, [EMAIL])
    expect(out.value).toBe('dory@example.com')
    expect(out.needsClarification).toBe(false)
  })

  it('postProcess turns unusable LLM values into clarification, never a guess', () => {
    const raw: Partial<Interpretation> = {
      intent: 'answer',
      value: 'definitely not a date',
      confidence: 0.9,
    }
    const out = postProcess(raw, DOB, [DOB])
    expect(out.value).toBeNull()
    expect(out.needsClarification).toBe(true)
    expect(out.clarification).toBeTruthy()
  })

  it('postProcess drops invalid additionalFields', () => {
    const raw: Partial<Interpretation> = {
      intent: 'answer',
      value: 'Montreal, Quebec, Canada',
      confidence: 0.9,
      additionalFields: [
        { key: 'province', value: 'QC' },
        { key: 'country', value: 'Atlantis' },
        { key: 'nonexistent', value: 'x' },
      ],
    }
    const out = postProcess(raw, NAME, ALL_FIELDS)
    expect(out.additionalFields).toEqual([{ key: 'province', value: 'QC' }])
  })

  it('postProcess honors low model confidence', () => {
    const raw: Partial<Interpretation> = { intent: 'answer', value: 'Jane', confidence: 0.3 }
    const out = postProcess(raw, NAME, [NAME])
    expect(out.needsClarification).toBe(true)
  })
})

describe('interpretUtterance', () => {
  it('uses the local interpreter when client is null', async () => {
    const out = await interpretUtterance('Canada', COUNTRY, { client: null })
    expect(out.value).toBe('CA')
  })

  it('uses a provided LLM client and post-processes its output', async () => {
    const out = await interpretUtterance('canada-ish', COUNTRY, {
      fields: ALL_FIELDS,
      client: async () => ({ intent: 'answer', value: 'Canada', confidence: 0.9, needsClarification: false }),
    })
    expect(out.value).toBe('CA')
  })

  it('falls back to local interpretation when the client throws', async () => {
    const out = await interpretUtterance('Canada', COUNTRY, {
      client: async () => {
        throw new Error('network down')
      },
    })
    expect(out.value).toBe('CA')
  })

  it('detects commands deterministically without calling the client', async () => {
    let called = false
    const client = async () => {
      called = true
      return { intent: 'answer' as const, value: 'x', confidence: 0.9, needsClarification: false }
    }
    const out = await interpretUtterance('go to phone number', EMPLOYMENT, {
      fields: ALL_FIELDS,
      client,
    })
    expect(called).toBe(false)
    expect(out.command).toBe('goto')
    expect(out.commandTarget).toBe('phone')
  })
})

describe('parseSpokenDate', () => {
  it.each([
    ['1990-03-03', '1990-03-03'],
    ['March 3rd 1990', '1990-03-03'],
    ['march third nineteen ninety', '1990-03-03'],
    ['3 March 1990', '1990-03-03'],
    ['03/15/1990', '1990-03-15'],
    ['15/03/1990', '1990-03-15'],
    ['December 25, 2000', '2000-12-25'],
  ])('%s -> %s', (input, expected) => {
    expect(parseSpokenDate(input)).toBe(expected)
  })

  it.each([['the nineteenth'], ['someday'], ['February 30 2001'], ['']])('rejects %s', (input) => {
    expect(parseSpokenDate(input)).toBeNull()
  })
})

describe('matchOptions', () => {
  it('matches single options with confidence', () => {
    expect(matchOptions('Canada', COUNTRY.options).values).toEqual(['CA'])
    expect(matchOptions('Germany', COUNTRY.options).values).toEqual([])
  })

  it('matches multiple options for checkboxes', () => {
    const m = matchOptions('sports and music', INTERESTS.options, true)
    expect(m.values).toEqual(['sports', 'music'])
  })
})
