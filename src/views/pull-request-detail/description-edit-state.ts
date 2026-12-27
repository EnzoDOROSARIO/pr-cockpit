import { Schema } from 'effect'
import { setMarkdownTaskChecked } from '../../domain/markdown-task-edits.ts'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import type { ReviewField, ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import {
  caretAfterTextEdit,
  noWritingState,
  resetWritingField,
  withWritingMode,
  withoutWritingField,
  writingCaretMoved,
  writingCompletionActivated,
  writingCompletionAnswered,
  writingCompletionBlurred,
  writingCompletionChosen,
  writingCompletionDismissed,
  writingCompletionHovered,
  writingCompletionMoved,
  writingCompletionPointerSeen,
  writingCompletionProbed,
  writingCompletionReady,
  writingFieldOf,
  writingModeOf,
  WritingState,
} from '../pull-request-review/writing-state.ts'
import type { WritingAsk, WritingFieldState, WritingMode } from '../pull-request-review/writing-state.ts'
import { descriptionWriteAnswerOf } from './description-edit-message.ts'
import type { DescriptionMessage } from './description-edit-message.ts'

const DESCRIPTION_FIELD_PREFIX = 'description:'

export const descriptionFieldKey = (key: string): string => `${DESCRIPTION_FIELD_PREFIX}${key}`

export const descriptionFieldOf = (key: string): ReviewField => ({ _tag: 'Description', key })

export const descriptionKeyOfFieldKey = (fieldKey: string): string | null =>
  fieldKey.startsWith(DESCRIPTION_FIELD_PREFIX) ? fieldKey.slice(DESCRIPTION_FIELD_PREFIX.length) : null

export const descriptionKeyOfReviewMessage = (message: ReviewMessage): string | null => {
  switch (message._tag) {
    case 'TypedText':
    case 'SelectedWritingMode':
    case 'MovedWritingTab':
    case 'WritingFocused':
    case 'WritingComposed':
    case 'OpenedField':
    case 'ClosedField':
    case 'DiscardedFieldText':
    case 'SubmittedField':
      return message.field._tag === 'Description' ? message.field.key : null
    case 'WritingBlurred':
    case 'WritingCaretMoved':
    case 'WritingCaretProbed':
    case 'WritingCompletionReady':
    case 'WritingCompletionFound':
    case 'WritingCompletionMoved':
    case 'WritingCompletionDismissed':
    case 'WritingCompletionActivated':
    case 'WritingCompletionPointer':
    case 'WritingCompletionHovered':
    case 'WritingCompletionChosen':
    case 'CompletedWritingInsertion':
      return descriptionKeyOfFieldKey(message.fieldKey)
    default:
      return null
  }
}

export const DescriptionEditor = Schema.Struct({
  body: Schema.String,
  expectedBody: Schema.String,
  failure: Schema.NullOr(Schema.String),
  changedCurrent: Schema.NullOr(Schema.String),
})
export type DescriptionEditor = typeof DescriptionEditor.Type

export const DescriptionDraft = Schema.Struct({
  acceptedAtReadSeq: Schema.NullOr(Schema.Int),
  body: Schema.String,
})
export type DescriptionDraft = typeof DescriptionDraft.Type

export const DescriptionWrite = Schema.Struct({
  id: Schema.Int,
  kind: Schema.Literals(['Tick', 'Save']),
  body: Schema.String,
  expectedBody: Schema.String,
})
export type DescriptionWrite = typeof DescriptionWrite.Type

export const DescriptionNotice = Schema.TaggedUnion({
  ChangedOnForge: {},
  Failed: { message: Schema.String },
})
export type DescriptionNotice = typeof DescriptionNotice.Type

export const DescriptionEditEntry = Schema.Struct({
  nextWriteId: Schema.Int,
  editor: Schema.NullOr(DescriptionEditor),
  draft: Schema.NullOr(DescriptionDraft),
  writes: Schema.Array(DescriptionWrite),
  running: Schema.NullOr(Schema.Int),
  notice: Schema.NullOr(DescriptionNotice),
  writing: WritingState,
  writingRequestId: Schema.Int,
})
export type DescriptionEditEntry = typeof DescriptionEditEntry.Type

export const DescriptionEditState = Schema.Struct({
  entries: Schema.Record(Schema.String, DescriptionEditEntry),
})
export type DescriptionEditState = typeof DescriptionEditState.Type

export const initialDescriptionEntry: DescriptionEditEntry = {
  nextWriteId: 1,
  editor: null,
  draft: null,
  writes: [],
  running: null,
  notice: null,
  writing: noWritingState,
  writingRequestId: 1,
}

export const initialDescriptionEditState: DescriptionEditState = { entries: {} }

export interface DescriptionStep {
  readonly state: DescriptionEditState
  readonly start: DescriptionWrite | null
}

export interface DescriptionWritingStep {
  readonly state: DescriptionEditState
  readonly start: DescriptionWrite | null
  readonly asks: ReadonlyArray<WritingAsk>
  readonly focus: 'field' | { readonly tab: WritingMode } | null
}

const step = (state: DescriptionEditState, start: DescriptionWrite | null = null): DescriptionStep => ({ state, start })

const writingStep = (
  state: DescriptionEditState,
  options: {
    readonly start?: DescriptionWrite | null
    readonly asks?: ReadonlyArray<WritingAsk>
    readonly focus?: 'field' | { readonly tab: WritingMode } | null
  } = {},
): DescriptionWritingStep => ({
  state,
  start: options.start ?? null,
  asks: options.asks ?? [],
  focus: options.focus ?? null,
})

export const textareaTextOf = (text: string): string => text.replaceAll(/\r\n?/gu, '\n')

export const descriptionEntryOf = (state: DescriptionEditState, key: string): DescriptionEditEntry => state.entries[key] ?? initialDescriptionEntry

const changeEntry = (state: DescriptionEditState, key: string, next: DescriptionEditEntry): DescriptionEditState => {
  if (state.entries[key] === undefined && next === initialDescriptionEntry) {
    return state
  }
  const current = state.entries[key]
  if (current !== undefined && current === next) {
    return state
  }
  return { ...state, entries: { ...state.entries, [key]: next } }
}

export const descriptionEditorOf = (state: DescriptionEditState, key: string): DescriptionEditor | null => state.entries[key]?.editor ?? null

export const descriptionDraftOf = (state: DescriptionEditState, key: string): DescriptionDraft | null => state.entries[key]?.draft ?? null

export const descriptionBodyOf = (detailBody: string, state: DescriptionEditState, key: string): string => descriptionDraftOf(state, key)?.body ?? detailBody

export const descriptionSavingOf = (state: DescriptionEditState, key: string): boolean => (state.entries[key]?.writes.length ?? 0) > 0

export const descriptionNoticeOf = (state: DescriptionEditState, key: string): DescriptionNotice | null => state.entries[key]?.notice ?? null

export const descriptionWritingOf = (state: DescriptionEditState, key: string): WritingFieldState =>
  writingFieldOf(descriptionEntryOf(state, key).writing, descriptionFieldKey(key))

export const descriptionWritingModeOf = (state: DescriptionEditState, key: string): WritingMode =>
  writingModeOf(descriptionEntryOf(state, key).writing, descriptionFieldKey(key))

export const openDescriptionEditor = (state: DescriptionEditState, key: string, body: string): DescriptionEditState => {
  const entry = descriptionEntryOf(state, key)
  if (entry.editor !== null) {
    return state
  }
  return changeEntry(state, key, {
    ...entry,
    editor: { body, expectedBody: body, failure: null, changedCurrent: null },
    notice: null,
    writing: withoutWritingField(entry.writing, descriptionFieldKey(key)),
  })
}

export const cancelDescriptionEdit = (state: DescriptionEditState, key: string): DescriptionEditState => {
  const entry = state.entries[key]
  if (entry === undefined || entry.editor === null || entry.writes.length > 0) {
    return state
  }
  const fieldKey = descriptionFieldKey(key)
  return changeEntry(state, key, {
    ...entry,
    editor: null,
    writing: withoutWritingField(entry.writing, fieldKey),
  })
}

export const submitDescriptionEdit = (state: DescriptionEditState, key: string): DescriptionStep => {
  const entry = descriptionEntryOf(state, key)
  const editor = entry.editor
  if (editor === null || entry.writes.length > 0) {
    return step(state)
  }
  const fieldKey = descriptionFieldKey(key)
  if (textareaTextOf(editor.body) === textareaTextOf(editor.expectedBody)) {
    return step(
      changeEntry(state, key, {
        ...entry,
        editor: null,
        writing: withoutWritingField(entry.writing, fieldKey),
      }),
    )
  }
  const id = entry.nextWriteId
  const write: DescriptionWrite = { id, kind: 'Save', body: editor.body, expectedBody: editor.expectedBody }
  return step(
    changeEntry(state, key, {
      ...entry,
      nextWriteId: id + 1,
      editor: { ...editor, failure: null },
      draft: { acceptedAtReadSeq: null, body: editor.body },
      writes: [write],
      running: id,
      notice: null,
      writing: resetWritingField(entry.writing, fieldKey),
    }),
    write,
  )
}

export const clickedDescriptionTask = (
  state: DescriptionEditState,
  key: string,
  detailBody: string,
  mayEdit: boolean,
  markerOffset: number,
  checked: boolean,
): DescriptionStep => {
  if (!mayEdit) {
    return step(state)
  }
  const entry = descriptionEntryOf(state, key)
  if (entry.editor !== null) {
    return step(state)
  }
  const before = descriptionBodyOf(detailBody, state, key)
  const body = setMarkdownTaskChecked(before, markerOffset, checked)
  if (body === before) {
    return step(state)
  }
  const id = entry.nextWriteId
  const write: DescriptionWrite = { id, kind: 'Tick', body, expectedBody: before }
  const start = entry.writes.length === 0 ? write : null
  const running = entry.writes.length === 0 ? id : (entry.running ?? id)
  return step(
    changeEntry(state, key, {
      ...entry,
      nextWriteId: id + 1,
      draft: { acceptedAtReadSeq: null, body },
      writes: [...entry.writes, write],
      running,
      notice: null,
    }),
    start,
  )
}

export const descriptionAfterDetailRead = (state: DescriptionEditState, key: string, detailReadSeq: number): DescriptionEditState => {
  const entry = state.entries[key]
  if (entry === undefined || entry.draft === null || entry.writes.length > 0) {
    return state
  }
  const accepted = entry.draft.acceptedAtReadSeq
  if (accepted !== null && detailReadSeq <= accepted) {
    return state
  }
  return changeEntry(state, key, { ...entry, draft: null })
}

export const settleDescriptionEdit = (
  state: DescriptionEditState,
  message: Extract<DescriptionMessage, { readonly _tag: 'SucceededEdit' | 'FailedEdit' }>,
  detailReadSeq: number,
): DescriptionStep => {
  const key = pullRequestTargetKey(message.pullRequest)
  const entry = state.entries[key]
  if (entry === undefined || entry.running !== message.writeId) {
    return step(state)
  }
  const write = entry.writes.find(each => each.id === message.writeId)
  if (write === undefined) {
    return step(state)
  }
  const answer = descriptionWriteAnswerOf(message)
  const remaining = entry.writes.filter(each => each.id !== message.writeId)
  const nextWrite = remaining[0] ?? null
  const fieldKey = descriptionFieldKey(key)

  if (answer._tag === 'Done') {
    if (write.kind === 'Save') {
      return step(
        changeEntry(state, key, {
          ...entry,
          editor: null,
          draft: { acceptedAtReadSeq: remaining.length > 0 ? null : detailReadSeq, body: write.body },
          writes: remaining,
          running: nextWrite?.id ?? null,
          notice: null,
          writing: withoutWritingField(entry.writing, fieldKey),
        }),
        nextWrite,
      )
    }
    return step(
      changeEntry(state, key, {
        ...entry,
        draft: { acceptedAtReadSeq: remaining.length > 0 ? null : detailReadSeq, body: entry.draft?.body ?? write.body },
        writes: remaining,
        running: nextWrite?.id ?? null,
      }),
      nextWrite,
    )
  }

  if (answer._tag === 'ChangedOnForge') {
    const current = answer.current
    const editor = entry.editor
    return step(
      changeEntry(state, key, {
        ...entry,
        editor: editor === null ? null : { ...editor, expectedBody: current, changedCurrent: current, failure: null },
        draft: { acceptedAtReadSeq: detailReadSeq, body: current },
        writes: [],
        running: null,
        notice: editor === null ? { _tag: 'ChangedOnForge' } : null,
        writing: resetWritingField(entry.writing, fieldKey),
      }),
    )
  }

  const reason = answer.reason
  if (write.kind === 'Save') {
    if (entry.editor !== null) {
      return step(
        changeEntry(state, key, {
          ...entry,
          editor: { ...entry.editor, failure: reason },
          draft: null,
          writes: [],
          running: null,
          notice: null,
          writing: resetWritingField(entry.writing, fieldKey),
        }),
      )
    }
    return step(
      changeEntry(state, key, {
        ...entry,
        draft: { acceptedAtReadSeq: detailReadSeq, body: write.expectedBody },
        writes: [],
        running: null,
        notice: { _tag: 'Failed', message: reason },
      }),
    )
  }

  const draft = { acceptedAtReadSeq: detailReadSeq, body: write.expectedBody }
  if (entry.editor !== null) {
    return step(
      changeEntry(state, key, {
        ...entry,
        editor: { ...entry.editor, failure: reason },
        draft,
        writes: [],
        running: null,
        notice: null,
      }),
    )
  }
  return step(
    changeEntry(state, key, {
      ...entry,
      draft,
      writes: [],
      running: null,
      notice: { _tag: 'Failed', message: reason },
    }),
  )
}

const writingWithAsks = (
  state: DescriptionEditState,
  key: string,
  entry: DescriptionEditEntry,
  writing: WritingState,
  asks: ReadonlyArray<WritingAsk>,
  start: DescriptionWrite | null = null,
): DescriptionWritingStep => {
  const wait = asks.find(ask => ask._tag === 'WaitWritingCompletion')
  const writingRequestId = wait === undefined ? entry.writingRequestId : Math.max(entry.writingRequestId, wait.request.id + 1)
  const next = { ...entry, writing, writingRequestId }
  return writingStep(changeEntry(state, key, next), { start, asks })
}

export const descriptionWritingMessage = (state: DescriptionEditState, key: string, message: ReviewMessage): DescriptionWritingStep => {
  const fieldKey = descriptionFieldKey(key)
  const entry = descriptionEntryOf(state, key)
  const editor = entry.editor
  const unchanged = writingStep(state)

  switch (message._tag) {
    case 'TypedText': {
      if (editor === null) {
        return unchanged
      }
      const previous = textareaTextOf(editor.body)
      const text = textareaTextOf(message.text)
      const caret = message.selectionStart ?? message.selectionEnd ?? caretAfterTextEdit(previous, text)
      const people = message.localPeople ?? writingFieldOf(entry.writing, fieldKey).localPeople
      const written = writingCaretMoved(entry.writing, fieldKey, {
        text,
        caret,
        people,
        requestId: entry.writingRequestId,
        ...(message.composing === undefined ? null : { composing: message.composing }),
        ...(message.selectionEnd === undefined || message.selectionEnd === null ? null : { selectionEnd: message.selectionEnd }),
      })
      return writingWithAsks(state, key, { ...entry, editor: { ...editor, body: text } }, written.writing, written.asks)
    }
    case 'SelectedWritingMode': {
      if (editor === null || entry.writes.length > 0) {
        return unchanged
      }
      const writing = withWritingMode(entry.writing, fieldKey, message.mode)
      const next = writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing })
      return writingStep(next, { focus: message.mode === 'write' ? 'field' : null })
    }
    case 'MovedWritingTab': {
      if (editor === null || entry.writes.length > 0) {
        return unchanged
      }
      const writing = withWritingMode(entry.writing, fieldKey, message.mode)
      const next = writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing })
      return writingStep(next, { focus: message.mode === 'write' ? 'field' : { tab: message.mode } })
    }
    case 'WritingFocused': {
      if (editor === null) {
        return unchanged
      }
      const writing = withWritingMode(entry.writing, fieldKey, 'write')
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingBlurred': {
      const writing = writingCompletionBlurred(entry.writing, fieldKey)
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingComposed': {
      if (editor === null) {
        return unchanged
      }
      const writing = resetWritingField(entry.writing, fieldKey)
      const next = changeEntry(state, key, { ...entry, editor: { ...editor, body: textareaTextOf(message.text) }, writing })
      return writingStep(next, { asks: [{ _tag: 'ReadWritingCaret', fieldKey, localPeople: [...message.localPeople] }] })
    }
    case 'WritingCaretMoved': {
      if (editor === null) {
        return unchanged
      }
      const written = writingCaretMoved(entry.writing, fieldKey, {
        text: textareaTextOf(editor.body),
        caret: message.caret,
        people: message.localPeople,
        requestId: entry.writingRequestId,
        ...(message.composing === undefined ? null : { composing: message.composing }),
        ...(message.selectionEnd === undefined ? null : { selectionEnd: message.selectionEnd }),
      })
      return writingWithAsks(state, key, entry, written.writing, written.asks)
    }
    case 'WritingCaretProbed': {
      const probed = writingCompletionProbed(entry.writing, fieldKey, message.localPeople)
      return writingStep(state, { asks: probed.asks })
    }
    case 'WritingCompletionReady': {
      const written = writingCompletionReady(entry.writing, fieldKey, message.request)
      return writingWithAsks(state, key, entry, written.writing, written.asks)
    }
    case 'WritingCompletionFound': {
      const written = writingCompletionAnswered(entry.writing, fieldKey, message.request, message.completion)
      return writingWithAsks(state, key, entry, written.writing, written.asks)
    }
    case 'WritingCompletionMoved': {
      const writing = writingCompletionMoved(entry.writing, fieldKey, message.delta)
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingCompletionDismissed': {
      const writing = writingCompletionDismissed(entry.writing, fieldKey)
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingCompletionActivated': {
      const writing = writingCompletionActivated(entry.writing, fieldKey, message.index)
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingCompletionPointer': {
      const writing = writingCompletionPointerSeen(entry.writing, fieldKey, message.x, message.y)
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingCompletionHovered': {
      const writing = writingCompletionHovered(entry.writing, fieldKey, message.index, message.x, message.y)
      return writingStep(writing === entry.writing ? state : changeEntry(state, key, { ...entry, writing }))
    }
    case 'WritingCompletionChosen': {
      if (editor === null) {
        return unchanged
      }
      const written = writingCompletionChosen(entry.writing, fieldKey, message.index, textareaTextOf(editor.body))
      return writingWithAsks(state, key, entry, written.writing, written.asks)
    }
    case 'WritingCompletionKeptFocus':
    case 'CompletedWritingInsertion':
      return unchanged
    case 'OpenedField':
    case 'DiscardedFieldText':
      return unchanged
    case 'SubmittedField': {
      const submitted = submitDescriptionEdit(state, key)
      return writingStep(submitted.state, { start: submitted.start })
    }
    case 'ClosedField': {
      if (editor === null || entry.writes.length > 0) {
        return unchanged
      }
      const next = changeEntry(state, key, {
        ...entry,
        editor: null,
        writing: withoutWritingField(entry.writing, fieldKey),
      })
      return writingStep(next)
    }
    default:
      return unchanged
  }
}
