import { describe, expect, it } from '@effect/vitest'
import { titleEditFocusIsFree } from './focus-title-input.ts'

const attrs =
  (values: Readonly<Record<string, string>>) =>
  (name: string): string | null =>
    values[name] ?? null

describe('title edit focus rule', () => {
  it('leaves a comment field’s focus alone', () => {
    const body = {}
    const commentField = { getAttribute: attrs({}), parentElement: null }
    expect(titleEditFocusIsFree({ activeElement: commentField, body })).toBe(false)
  })

  it('moves focus to the title input when focus is free, on the pencil, or still in the title editor', () => {
    const body = {}
    const pencil = { getAttribute: attrs({ 'data-pr-title-edit-button': '' }), parentElement: null }
    const input = { getAttribute: attrs({ 'data-pr-title-input': '' }), parentElement: null }
    const cancel = { getAttribute: attrs({ 'data-pr-title-cancel': '' }), parentElement: null }
    const editorChild = { getAttribute: attrs({}), parentElement: input }

    expect(titleEditFocusIsFree({ activeElement: null, body })).toBe(true)
    expect(titleEditFocusIsFree({ activeElement: body, body })).toBe(true)
    expect(titleEditFocusIsFree({ activeElement: pencil, body })).toBe(true)
    expect(titleEditFocusIsFree({ activeElement: input, body })).toBe(true)
    expect(titleEditFocusIsFree({ activeElement: cancel, body })).toBe(true)
    expect(titleEditFocusIsFree({ activeElement: editorChild, body })).toBe(true)
  })
})
