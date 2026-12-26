import { Schema } from 'effect'

export const WritingMode = Schema.Literals(['write', 'preview'])
export type WritingMode = typeof WritingMode.Type

export const WritingFieldState = Schema.Struct({
  mode: WritingMode,
})
export type WritingFieldState = typeof WritingFieldState.Type

export const WritingState = Schema.Record(Schema.String, WritingFieldState)
export type WritingState = typeof WritingState.Type

export const noWritingState: WritingState = {}

export const writingModeOf = (writing: WritingState, fieldKey: string): WritingMode => writing[fieldKey]?.mode ?? 'write'

export const withWritingMode = (writing: WritingState, fieldKey: string, mode: WritingMode): WritingState => {
  if (mode === 'write') {
    return withoutWritingField(writing, fieldKey)
  }
  return writing[fieldKey]?.mode === mode ? writing : { ...writing, [fieldKey]: { ...writing[fieldKey], mode } }
}

export const withoutWritingField = (writing: WritingState, fieldKey: string): WritingState => {
  if (!Object.hasOwn(writing, fieldKey)) {
    return writing
  }
  const { [fieldKey]: _gone, ...rest } = writing
  return rest
}

export const writingAfterTexts = (
  writing: WritingState,
  before: ReadonlyArray<{ readonly fieldKey: string; readonly text: string }>,
  after: ReadonlyArray<{ readonly fieldKey: string; readonly text: string }>,
): WritingState => {
  const afterTexts = new Map(after.map(entry => [entry.fieldKey, entry.text]))
  let next = writing
  for (const entry of before) {
    const text = afterTexts.get(entry.fieldKey)
    if (text === undefined || (text === '' && entry.text !== '')) {
      next = withoutWritingField(next, entry.fieldKey)
    }
  }
  return next
}
