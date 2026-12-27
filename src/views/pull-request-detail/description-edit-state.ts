import { Schema } from 'effect'
import { setMarkdownTaskChecked } from '../../domain/markdown-task-edits.ts'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { descriptionWriteAnswerOf } from './description-edit-message.ts'
import type { DescriptionMessage } from './description-edit-message.ts'

export const DescriptionEditor = Schema.Struct({
  key: Schema.String,
  body: Schema.String,
  expectedBody: Schema.String,
  preview: Schema.Boolean,
  failure: Schema.NullOr(Schema.String),
  changedCurrent: Schema.NullOr(Schema.String),
})
export type DescriptionEditor = typeof DescriptionEditor.Type

export const DescriptionDraft = Schema.Struct({
  key: Schema.String,
  readSeq: Schema.Int,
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

export const DescriptionEditState = Schema.Struct({
  key: Schema.NullOr(Schema.String),
  detailReadSeq: Schema.Int,
  nextWriteId: Schema.Int,
  editor: Schema.NullOr(DescriptionEditor),
  draft: Schema.NullOr(DescriptionDraft),
  writes: Schema.Array(DescriptionWrite),
  running: Schema.NullOr(Schema.Int),
  notice: Schema.NullOr(DescriptionNotice),
})
export type DescriptionEditState = typeof DescriptionEditState.Type

export const initialDescriptionEditState: DescriptionEditState = {
  key: null,
  detailReadSeq: 0,
  nextWriteId: 1,
  editor: null,
  draft: null,
  writes: [],
  running: null,
  notice: null,
}

export interface DescriptionStep {
  readonly state: DescriptionEditState
  readonly start: DescriptionWrite | null
}

const step = (state: DescriptionEditState, start: DescriptionWrite | null = null): DescriptionStep => ({ state, start })

export const textareaTextOf = (text: string): string => text.replaceAll(/\r\n?/gu, '\n')

export const descriptionEditorOf = (state: DescriptionEditState, key: string): DescriptionEditor | null =>
  state.key === key && state.editor !== null && state.editor.key === key ? state.editor : null

export const descriptionDraftOf = (state: DescriptionEditState, key: string): DescriptionDraft | null =>
  state.key === key && state.draft !== null && state.draft.key === key ? state.draft : null

export const descriptionBodyOf = (detailBody: string, state: DescriptionEditState, key: string): string => descriptionDraftOf(state, key)?.body ?? detailBody

export const descriptionSavingOf = (state: DescriptionEditState, key: string): boolean => state.key === key && state.writes.length > 0

export const descriptionNoticeOf = (state: DescriptionEditState, key: string): DescriptionNotice | null => (state.key === key ? state.notice : null)

const rescope = (state: DescriptionEditState, key: string): DescriptionEditState =>
  state.key === key
    ? state
    : {
        ...initialDescriptionEditState,
        key,
        detailReadSeq: state.detailReadSeq,
        nextWriteId: state.nextWriteId,
      }

export const openDescriptionEditor = (state: DescriptionEditState, key: string, body: string): DescriptionEditState => {
  const scoped = rescope(state, key)
  if (descriptionEditorOf(scoped, key) !== null) {
    return scoped
  }
  return {
    ...scoped,
    editor: { key, body, expectedBody: body, preview: false, failure: null, changedCurrent: null },
    notice: null,
  }
}

export const typedDescriptionText = (state: DescriptionEditState, key: string, text: string): DescriptionEditState => {
  const editor = descriptionEditorOf(state, key)
  return editor === null ? state : { ...state, editor: { ...editor, body: text } }
}

export const selectDescriptionMode = (state: DescriptionEditState, key: string, mode: 'write' | 'preview'): DescriptionEditState => {
  const editor = descriptionEditorOf(state, key)
  if (editor === null || state.writes.length > 0) {
    return state
  }
  const preview = mode === 'preview'
  return editor.preview === preview ? state : { ...state, editor: { ...editor, preview } }
}

export const cancelDescriptionEdit = (state: DescriptionEditState, key: string): DescriptionEditState => {
  const editor = descriptionEditorOf(state, key)
  if (editor === null || state.writes.length > 0) {
    return state
  }
  return { ...state, editor: null }
}

export const submitDescriptionEdit = (state: DescriptionEditState, key: string): DescriptionStep => {
  const editor = descriptionEditorOf(state, key)
  if (editor === null || state.writes.length > 0) {
    return step(state)
  }
  if (textareaTextOf(editor.body) === textareaTextOf(editor.expectedBody)) {
    return step({ ...state, editor: null })
  }
  const id = state.nextWriteId
  const write: DescriptionWrite = { id, kind: 'Save', body: editor.body, expectedBody: editor.expectedBody }
  return step(
    {
      ...state,
      nextWriteId: id + 1,
      editor: { ...editor, failure: null },
      draft: { key, readSeq: state.detailReadSeq, body: editor.body },
      writes: [write],
      running: id,
      notice: null,
    },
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
  const scoped = rescope(state, key)
  if (descriptionEditorOf(scoped, key) !== null) {
    return step(state)
  }
  const before = descriptionBodyOf(detailBody, scoped, key)
  const body = setMarkdownTaskChecked(before, markerOffset, checked)
  if (body === before) {
    return step(state)
  }
  const id = scoped.nextWriteId
  const write: DescriptionWrite = { id, kind: 'Tick', body, expectedBody: before }
  const start = scoped.writes.length === 0 ? write : null
  const running = scoped.writes.length === 0 ? id : (scoped.running ?? id)
  return step(
    {
      ...scoped,
      nextWriteId: id + 1,
      draft: { key, readSeq: scoped.detailReadSeq, body },
      writes: [...scoped.writes, write],
      running,
      notice: null,
    },
    start,
  )
}

export const descriptionAfterDetailRead = (state: DescriptionEditState, key: string): DescriptionEditState => {
  const detailReadSeq = state.detailReadSeq + 1
  if (state.draft === null) {
    return { ...state, detailReadSeq }
  }
  if (state.draft.key !== key) {
    return { ...state, detailReadSeq, draft: null }
  }
  if (state.writes.length > 0) {
    return { ...state, detailReadSeq, draft: { ...state.draft, readSeq: detailReadSeq } }
  }
  return { ...state, detailReadSeq, draft: null }
}

export const settleDescriptionEdit = (
  state: DescriptionEditState,
  message: Extract<DescriptionMessage, { readonly _tag: 'SucceededEdit' | 'FailedEdit' }>,
): DescriptionStep => {
  const key = pullRequestTargetKey(message.pullRequest)
  if (state.key !== key || state.running !== message.writeId) {
    return step(state)
  }
  const write = state.writes.find(each => each.id === message.writeId)
  if (write === undefined) {
    return step(state)
  }
  const answer = descriptionWriteAnswerOf(message)
  const remaining = state.writes.filter(each => each.id !== message.writeId)
  const draftReadSeq = state.draft?.key === key ? state.draft.readSeq : state.detailReadSeq
  const nextWrite = remaining[0] ?? null

  if (answer._tag === 'Done') {
    if (write.kind === 'Save') {
      return step(
        {
          ...state,
          editor: null,
          draft: { key, readSeq: draftReadSeq, body: write.body },
          writes: remaining,
          running: nextWrite?.id ?? null,
          notice: null,
        },
        nextWrite,
      )
    }
    return step(
      {
        ...state,
        draft: state.draft?.key === key ? state.draft : { key, readSeq: draftReadSeq, body: write.body },
        writes: remaining,
        running: nextWrite?.id ?? null,
      },
      nextWrite,
    )
  }

  if (answer._tag === 'ChangedOnForge') {
    const editor = descriptionEditorOf(state, key)
    const current = answer.current
    return step({
      ...state,
      editor: editor === null ? null : { ...editor, expectedBody: current, changedCurrent: current, failure: null },
      draft: { key, readSeq: state.detailReadSeq, body: current },
      writes: [],
      running: null,
      notice: editor === null ? { _tag: 'ChangedOnForge' } : null,
    })
  }

  const reason = answer.reason
  if (write.kind === 'Save') {
    const editor = descriptionEditorOf(state, key)
    if (editor !== null) {
      return step({ ...state, editor: { ...editor, failure: reason }, draft: null, writes: [], running: null, notice: null })
    }
    return step({
      ...state,
      draft: { key, readSeq: state.detailReadSeq, body: write.expectedBody },
      writes: [],
      running: null,
      notice: { _tag: 'Failed', message: reason },
    })
  }

  const editor = descriptionEditorOf(state, key)
  const draft = { key, readSeq: state.detailReadSeq, body: write.expectedBody }
  if (editor !== null) {
    return step({ ...state, editor: { ...editor, failure: reason }, draft, writes: [], running: null, notice: null })
  }
  return step({
    ...state,
    draft,
    writes: [],
    running: null,
    notice: { _tag: 'Failed', message: reason },
  })
}
