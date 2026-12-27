import { describe, expect, it } from '@effect/vitest'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import { DescriptionMessage } from './description-edit-message.ts'
import {
  cancelDescriptionEdit,
  clickedDescriptionTask,
  descriptionAfterDetailRead,
  descriptionBodyOf,
  descriptionDraftOf,
  descriptionEditorOf,
  descriptionEntryOf,
  descriptionFieldKey,
  descriptionNoticeOf,
  descriptionWritingMessage,
  descriptionWritingModeOf,
  descriptionWritingOf,
  initialDescriptionEditState,
  openDescriptionEditor,
  settleDescriptionEdit,
  submitDescriptionEdit,
  textareaTextOf,
} from './description-edit-state.ts'
import type { DescriptionEditState } from './description-edit-state.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const key = pullRequestTargetKey(target)
const otherKey = pullRequestTargetKey(otherTarget)

const succeeded = (
  pullRequest: typeof target,
  write: { readonly id: number; readonly body: string; readonly expectedBody: string },
  output: Parameters<typeof DescriptionMessage.SucceededEdit>[0]['output'],
) =>
  DescriptionMessage.SucceededEdit({
    pullRequest,
    writeId: write.id,
    body: write.body,
    expectedBody: write.expectedBody,
    output,
  })

const fieldOf = (pullRequestKey: string) => ({ _tag: 'Description' as const, key: pullRequestKey })

const typed = (state: DescriptionEditState, pullRequestKey: string, text: string): DescriptionEditState =>
  descriptionWritingMessage(state, pullRequestKey, ReviewMessage.TypedText({ field: fieldOf(pullRequestKey), text, localPeople: [], composing: false })).state

const edited = (state: DescriptionEditState, text: string): DescriptionEditState => {
  const next = typed(state, key, text)
  expect(descriptionEditorOf(next, key)?.body).toBe(text)
  return next
}

describe('description edit state', () => {
  it('keeps the exact original expected body across CRLF and does not count an untouched textarea as changed', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Line one\r\nLine two')
    const untouched = submitDescriptionEdit(opened, key)
    expect(untouched.start).toBeNull()
    expect(descriptionEditorOf(untouched.state, key)).toBeNull()

    const typedText = edited(opened, 'Line one\nLine two changed')
    const submitted = submitDescriptionEdit(typedText, key)
    expect(submitted.start).toEqual({
      id: 1,
      kind: 'Save',
      body: 'Line one\nLine two changed',
      expectedBody: 'Line one\r\nLine two',
    })
    expect(textareaTextOf('Line one\r\nLine two')).toBe('Line one\nLine two')
  })

  it('closes on success and shows the saved body until the first host read after the save', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const typedText = edited(opened, 'New')
    const submitted = submitDescriptionEdit(typedText, key)
    const done = settleDescriptionEdit(submitted.state, succeeded(target, submitted.start!, { _tag: 'Done' }), 0)
    expect(descriptionEditorOf(done.state, key)).toBeNull()
    expect(descriptionBodyOf('Old', done.state, key)).toBe('New')

    const readDuringNothing = descriptionAfterDetailRead(done.state, key, 1)
    expect(descriptionBodyOf('Host body', readDuringNothing, key)).toBe('Host body')
  })

  it('keeps a saved or ticked body past a detail read started before acceptance, and lets a later read win', () => {
    const ticked = clickedDescriptionTask(initialDescriptionEditState, key, '- [ ] One\n', true, 2, true)
    const tickedDone = settleDescriptionEdit(ticked.state, succeeded(target, ticked.start!, { _tag: 'Done' }), 1)
    const staleTickRead = descriptionAfterDetailRead(tickedDone.state, key, 1)
    expect(descriptionBodyOf('- [ ] One\n', staleTickRead, key)).toBe('- [x] One\n')
    const freshTickRead = descriptionAfterDetailRead(staleTickRead, key, 2)
    expect(descriptionBodyOf('- [ ] One\n', freshTickRead, key)).toBe('- [ ] One\n')

    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const submitted = submitDescriptionEdit(edited(opened, 'New'), key)
    const savedDone = settleDescriptionEdit(submitted.state, succeeded(target, submitted.start!, { _tag: 'Done' }), 3)
    const staleSaveRead = descriptionAfterDetailRead(savedDone.state, key, 3)
    expect(descriptionBodyOf('Old', staleSaveRead, key)).toBe('New')
    const freshSaveRead = descriptionAfterDetailRead(staleSaveRead, key, 4)
    expect(descriptionBodyOf('Old', freshSaveRead, key)).toBe('Old')
  })

  it('keeps the optimistic body across a host read during a save and clears it on the next read', () => {
    const ticked = clickedDescriptionTask(initialDescriptionEditState, key, '- [ ] One\n', true, 2, true)
    const readDuringSave = descriptionAfterDetailRead(ticked.state, key, 0)
    expect(descriptionBodyOf('- [ ] One\n', readDuringSave, key)).toBe('- [x] One\n')
    const done = settleDescriptionEdit(readDuringSave, succeeded(target, ticked.start!, { _tag: 'Done' }), 0)
    expect(descriptionBodyOf('- [ ] One\n', done.state, key)).toBe('- [x] One\n')
    const afterSaveRead = descriptionAfterDetailRead(done.state, key, 1)
    expect(descriptionBodyOf('- [x] One from host\n', afterSaveRead, key)).toBe('- [x] One from host\n')
  })

  it('keeps typed text and the expected original across a refresh while the editor is open', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Started\r\nText')
    const typedText = edited(opened, 'Typed by hand')
    const refreshed = descriptionAfterDetailRead(typedText, key, 0)
    expect(descriptionEditorOf(refreshed, key)).toEqual({
      body: 'Typed by hand',
      expectedBody: 'Started\r\nText',
      failure: null,
      changedCurrent: null,
    })
    const submitted = submitDescriptionEdit(refreshed, key)
    expect(submitted.start?.expectedBody).toBe('Started\r\nText')
  })

  it('switches Write and Preview through the writing state, cancelling only when not saving and returning focus to the field', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Body')
    const preview = descriptionWritingMessage(opened, key, ReviewMessage.SelectedWritingMode({ field: fieldOf(key), mode: 'preview', focusTextarea: true }))
    expect(descriptionWritingModeOf(preview.state, key)).toBe('preview')
    expect(descriptionWritingOf(preview.state, key).mode).toBe('preview')
    expect(preview.focus).toBeNull()
    const write = descriptionWritingMessage(preview.state, key, ReviewMessage.SelectedWritingMode({ field: fieldOf(key), mode: 'write', focusTextarea: true }))
    expect(descriptionWritingModeOf(write.state, key)).toBe('write')
    expect(write.focus).toBe('field')
    expect(descriptionEditorOf(cancelDescriptionEdit(write.state, key), key)).toBeNull()

    const submitted = submitDescriptionEdit(edited(opened, 'Changed'), key)
    expect(cancelDescriptionEdit(submitted.state, key)).toBe(submitted.state)
    const whileSaving = descriptionWritingMessage(
      submitted.state,
      key,
      ReviewMessage.SelectedWritingMode({ field: fieldOf(key), mode: 'preview', focusTextarea: false }),
    )
    expect(descriptionWritingModeOf(whileSaving.state, key)).toBe('write')
  })

  it('starts completion on typing and answers it through the same writing state', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, '')
    const result = descriptionWritingMessage(opened, key, ReviewMessage.TypedText({ field: fieldOf(key), text: '@gr', localPeople: [], composing: false }))
    const wait = result.asks.find(ask => ask._tag === 'WaitWritingCompletion')
    expect(wait).toBeDefined()
    expect(wait?._tag === 'WaitWritingCompletion' ? wait.fieldKey : '').toBe(descriptionFieldKey(key))
    if (wait?._tag !== 'WaitWritingCompletion') {
      throw new Error('missing wait ask')
    }
    const ready = descriptionWritingMessage(
      result.state,
      key,
      ReviewMessage.WritingCompletionReady({ fieldKey: descriptionFieldKey(key), request: wait.request }),
    )
    expect(ready.asks[0]).toMatchObject({ _tag: 'FindWritingCompletion', request: wait.request })
    const found = descriptionWritingMessage(
      ready.state,
      key,
      ReviewMessage.WritingCompletionFound({
        fieldKey: descriptionFieldKey(key),
        request: wait.request,
        completion: { _tag: 'Mention', candidates: [{ login: 'grace', name: null }], truncated: false },
      }),
    )
    expect(descriptionWritingOf(found.state, key).completion?.status).toBe('idle')
    const chosen = descriptionWritingMessage(found.state, key, ReviewMessage.WritingCompletionChosen({ fieldKey: descriptionFieldKey(key), index: 0 }))
    expect(chosen.asks[0]).toMatchObject({ _tag: 'InsertWritingCompletion', replacement: '@grace ' })
  })

  it('keeps the typed text on ChangedOnForge, compares the second save with the present text, and shows it beside the editor', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const typedText = edited(opened, 'Mine')
    const submitted = submitDescriptionEdit(typedText, key)
    const changed = settleDescriptionEdit(submitted.state, succeeded(target, submitted.start!, { _tag: 'ChangedOnForge', current: 'GitHub\r\nNow' }), 0)
    expect(descriptionEditorOf(changed.state, key)).toMatchObject({
      body: 'Mine',
      expectedBody: 'GitHub\r\nNow',
      changedCurrent: 'GitHub\r\nNow',
      failure: null,
    })
    expect(descriptionBodyOf('Old', changed.state, key)).toBe('GitHub\r\nNow')
    const second = submitDescriptionEdit(changed.state, key)
    expect(second.start).toEqual({ id: 2, kind: 'Save', body: 'Mine', expectedBody: 'GitHub\r\nNow' })
    const done = settleDescriptionEdit(second.state, succeeded(target, second.start!, { _tag: 'Done' }), 0)
    expect(descriptionEditorOf(done.state, key)).toBeNull()
    expect(descriptionBodyOf('Old', done.state, key)).toBe('Mine')
  })

  it('keeps the editor and text on failure with the reason', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const typedText = edited(opened, 'Mine')
    const submitted = submitDescriptionEdit(typedText, key)
    const failed = settleDescriptionEdit(
      submitted.state,
      succeeded(target, submitted.start!, { _tag: 'NotPermitted', message: 'Your GitHub permissions do not let you edit #7.' }),
      0,
    )
    expect(descriptionEditorOf(failed.state, key)).toMatchObject({
      body: 'Mine',
      expectedBody: 'Old',
      failure: 'Your GitHub permissions do not let you edit #7.',
    })
    expect(descriptionDraftOf(failed.state, key)).toBeNull()
    expect(descriptionBodyOf('Old', failed.state, key)).toBe('Old')
  })

  it('sends two quick ticks one after the other, each compared with the body the previous one left', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    expect(first.start).toEqual({ id: 1, kind: 'Tick', body: '- [x] One\n- [ ] Two\n', expectedBody: base })
    const afterFirst = first.state
    const secondOffset = descriptionDraftOf(afterFirst, key)!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(afterFirst, key, base, true, secondOffset, true)
    expect(second.start).toBeNull()
    expect(descriptionEntryOf(second.state, key).writes).toHaveLength(2)
    expect(descriptionBodyOf(base, second.state, key)).toBe('- [x] One\n- [x] Two\n')

    const firstDone = settleDescriptionEdit(second.state, succeeded(target, first.start!, { _tag: 'Done' }), 0)
    expect(firstDone.start).toEqual({
      id: 2,
      kind: 'Tick',
      body: '- [x] One\n- [x] Two\n',
      expectedBody: '- [x] One\n- [ ] Two\n',
    })
    expect(descriptionBodyOf(base, firstDone.state, key)).toBe('- [x] One\n- [x] Two\n')
    const secondDone = settleDescriptionEdit(firstDone.state, succeeded(target, firstDone.start!, { _tag: 'Done' }), 0)
    expect(secondDone.start).toBeNull()
    expect(descriptionEntryOf(secondDone.state, key).writes).toEqual([])
    expect(descriptionBodyOf(base, secondDone.state, key)).toBe('- [x] One\n- [x] Two\n')
  })

  it('puts the box back and says why when a tick fails, keeping earlier successful ticks', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    const firstDone = settleDescriptionEdit(first.state, succeeded(target, first.start!, { _tag: 'Done' }), 0)
    const secondOffset = descriptionDraftOf(firstDone.state, key)!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(firstDone.state, key, base, true, secondOffset, true)
    const refused = settleDescriptionEdit(second.state, succeeded(target, second.start!, { _tag: 'Blocked', message: 'The branch is protected.' }), 0)
    expect(descriptionBodyOf(base, refused.state, key)).toBe('- [x] One\n- [ ] Two\n')
    expect(descriptionEntryOf(refused.state, key).writes).toEqual([])
    expect(descriptionNoticeOf(refused.state, key)).toEqual({ _tag: 'Failed', message: 'The branch is protected.' })
  })

  it('shows the forge text and warns on a tick ChangedOnForge, dropping queued ticks without overwriting', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    const secondOffset = descriptionDraftOf(first.state, key)!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(first.state, key, base, true, secondOffset, true)
    const changed = settleDescriptionEdit(second.state, succeeded(target, first.start!, { _tag: 'ChangedOnForge', current: '- [ ] One\n- [x] Two\n' }), 0)
    expect(changed.start).toBeNull()
    expect(descriptionEntryOf(changed.state, key).writes).toEqual([])
    expect(descriptionBodyOf(base, changed.state, key)).toBe('- [ ] One\n- [x] Two\n')
    expect(descriptionNoticeOf(changed.state, key)).toEqual({ _tag: 'ChangedOnForge' })
  })

  it('sends queued ticks and failures for one pull request while another is edited or ticked', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const otherBase = '- [ ] Other\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    const secondOffset = descriptionDraftOf(first.state, key)!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(first.state, key, base, true, secondOffset, true)
    const otherTick = clickedDescriptionTask(second.state, otherKey, otherBase, true, 2, true)
    expect(otherTick.start).toEqual({ id: 1, kind: 'Tick', body: '- [x] Other\n', expectedBody: otherBase })
    expect(descriptionEntryOf(otherTick.state, key).writes).toHaveLength(2)
    expect(descriptionEntryOf(otherTick.state, otherKey).writes).toHaveLength(1)

    const firstDone = settleDescriptionEdit(otherTick.state, succeeded(target, first.start!, { _tag: 'Done' }), 0)
    expect(firstDone.start?.body).toBe('- [x] One\n- [x] Two\n')
    expect(firstDone.start?.expectedBody).toBe('- [x] One\n- [ ] Two\n')

    const otherFailed = settleDescriptionEdit(firstDone.state, succeeded(otherTarget, otherTick.start!, { _tag: 'Blocked', message: 'Other refused.' }), 0)
    expect(descriptionNoticeOf(otherFailed.state, otherKey)).toEqual({ _tag: 'Failed', message: 'Other refused.' })
    expect(descriptionBodyOf(otherBase, otherFailed.state, otherKey)).toBe(otherBase)
    expect(descriptionEntryOf(otherFailed.state, key).writes).toHaveLength(1)

    const secondFailed = settleDescriptionEdit(otherFailed.state, succeeded(target, firstDone.start!, { _tag: 'Blocked', message: 'Seven refused.' }), 0)
    expect(descriptionNoticeOf(secondFailed.state, key)).toEqual({ _tag: 'Failed', message: 'Seven refused.' })
    expect(descriptionBodyOf(base, secondFailed.state, key)).toBe('- [x] One\n- [ ] Two\n')
    expect(descriptionNoticeOf(secondFailed.state, otherKey)).toEqual({ _tag: 'Failed', message: 'Other refused.' })
  })

  it('keeps one pull request’s editor text and failure while another is edited or ticked', () => {
    const openedSeven = openDescriptionEditor(initialDescriptionEditState, key, 'Body seven')
    const typedSeven = edited(openedSeven, 'Mine seven')
    const submitted = submitDescriptionEdit(typedSeven, key)
    const openedEight = openDescriptionEditor(submitted.state, otherKey, 'Body eight')
    const typedEight = typed(openedEight, otherKey, 'Mine eight')
    expect(descriptionEditorOf(typedEight, key)?.body).toBe('Mine seven')
    expect(descriptionEditorOf(typedEight, otherKey)?.body).toBe('Mine eight')

    const failedSeven = settleDescriptionEdit(typedEight, succeeded(target, submitted.start!, { _tag: 'Blocked', message: 'Seven refused.' }), 0)
    expect(descriptionEditorOf(failedSeven.state, key)).toMatchObject({ body: 'Mine seven', failure: 'Seven refused.' })
    expect(descriptionEditorOf(failedSeven.state, otherKey)).toMatchObject({ body: 'Mine eight', failure: null })

    const readEight = descriptionAfterDetailRead(failedSeven.state, otherKey, 0)
    expect(descriptionEditorOf(readEight, key)?.body).toBe('Mine seven')
    expect(descriptionBodyOf('Host eight', readEight, otherKey)).toBe('Host eight')
  })

  it('never lends one pull request’s text or notice to another and ignores answers without a matching write', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Body seven')
    const ticked = clickedDescriptionTask(opened, key, '- [ ] One\n', true, 2, true)
    expect(ticked.start).toBeNull()
    expect(descriptionEditorOf(ticked.state, otherKey)).toBeNull()
    expect(descriptionBodyOf('Body eight', ticked.state, otherKey)).toBe('Body eight')
    expect(descriptionNoticeOf(ticked.state, otherKey)).toBeNull()

    const stale = settleDescriptionEdit(opened, succeeded(target, { id: 99, body: 'Mine', expectedBody: 'Old' }, { _tag: 'Done' }), 0)
    expect(stale.state).toBe(opened)
  })
})
