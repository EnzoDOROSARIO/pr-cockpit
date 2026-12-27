import { describe, expect, it } from '@effect/vitest'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { DescriptionMessage } from './description-edit-message.ts'
import {
  cancelDescriptionEdit,
  clickedDescriptionTask,
  descriptionAfterDetailRead,
  descriptionBodyOf,
  descriptionEditorOf,
  descriptionNoticeOf,
  initialDescriptionEditState,
  openDescriptionEditor,
  selectDescriptionMode,
  settleDescriptionEdit,
  submitDescriptionEdit,
  typedDescriptionText,
} from './description-edit-state.ts'
import type { DescriptionEditState } from './description-edit-state.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const key = pullRequestTargetKey(target)
const otherKey = pullRequestTargetKey(otherTarget)

const succeeded = (
  write: { readonly id: number; readonly body: string; readonly expectedBody: string },
  output: Parameters<typeof DescriptionMessage.SucceededEdit>[0]['output'],
) =>
  DescriptionMessage.SucceededEdit({
    pullRequest: target,
    writeId: write.id,
    body: write.body,
    expectedBody: write.expectedBody,
    output,
  })

const edited = (state: DescriptionEditState, text: string): DescriptionEditState => {
  const typed = typedDescriptionText(state, key, text)
  expect(descriptionEditorOf(typed, key)?.body).toBe(text)
  return typed
}

describe('description edit state', () => {
  it('keeps the exact original expected body across CRLF and does not count an untouched textarea as changed', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Line one\r\nLine two')
    const untouched = submitDescriptionEdit(opened, key)
    expect(untouched.start).toBeNull()
    expect(untouched.state.editor).toBeNull()

    const typed = edited(opened, 'Line one\nLine two changed')
    const submitted = submitDescriptionEdit(typed, key)
    expect(submitted.start).toEqual({
      id: 1,
      kind: 'Save',
      body: 'Line one\nLine two changed',
      expectedBody: 'Line one\r\nLine two',
    })
  })

  it('closes on success and shows the saved body until the first host read after the save', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const typed = edited(opened, 'New')
    const submitted = submitDescriptionEdit(typed, key)
    const done = settleDescriptionEdit(submitted.state, succeeded(submitted.start!, { _tag: 'Done' }))
    expect(done.state.editor).toBeNull()
    expect(descriptionBodyOf('Old', done.state, key)).toBe('New')

    const readDuringNothing = descriptionAfterDetailRead(done.state, key)
    expect(descriptionBodyOf('Host body', readDuringNothing, key)).toBe('Host body')
  })

  it('keeps the optimistic body across a host read during a save and clears it on the next read', () => {
    const ticked = clickedDescriptionTask(initialDescriptionEditState, key, '- [ ] One\n', true, 2, true)
    const readDuringSave = descriptionAfterDetailRead(ticked.state, key)
    expect(descriptionBodyOf('- [ ] One\n', readDuringSave, key)).toBe('- [x] One\n')
    const done = settleDescriptionEdit(readDuringSave, succeeded(ticked.start!, { _tag: 'Done' }))
    expect(descriptionBodyOf('- [ ] One\n', done.state, key)).toBe('- [x] One\n')
    const afterSaveRead = descriptionAfterDetailRead(done.state, key)
    expect(descriptionBodyOf('- [x] One from host\n', afterSaveRead, key)).toBe('- [x] One from host\n')
  })

  it('keeps typed text and the expected original across a refresh while the editor is open', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Started\r\nText')
    const typed = edited(opened, 'Typed by hand')
    const refreshed = descriptionAfterDetailRead(typed, key)
    expect(descriptionEditorOf(refreshed, key)).toEqual({
      key,
      body: 'Typed by hand',
      expectedBody: 'Started\r\nText',
      preview: false,
      failure: null,
      changedCurrent: null,
    })
    const submitted = submitDescriptionEdit(refreshed, key)
    expect(submitted.start?.expectedBody).toBe('Started\r\nText')
  })

  it('cancels only when not saving, and switches mode only when not saving', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Body')
    const preview = selectDescriptionMode(opened, key, 'preview')
    expect(descriptionEditorOf(preview, key)?.preview).toBe(true)
    expect(descriptionEditorOf(cancelDescriptionEdit(preview, key), key)).toBeNull()

    const submitted = submitDescriptionEdit(edited(opened, 'Changed'), key)
    expect(cancelDescriptionEdit(submitted.state, key)).toBe(submitted.state)
    expect(selectDescriptionMode(submitted.state, key, 'preview')).toBe(submitted.state)
  })

  it('keeps the typed text on ChangedOnForge, compares the second save with the present text, and shows it beside the editor', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const typed = edited(opened, 'Mine')
    const submitted = submitDescriptionEdit(typed, key)
    const changed = settleDescriptionEdit(submitted.state, succeeded(submitted.start!, { _tag: 'ChangedOnForge', current: 'GitHub\r\nNow' }))
    expect(descriptionEditorOf(changed.state, key)).toMatchObject({
      body: 'Mine',
      expectedBody: 'GitHub\r\nNow',
      changedCurrent: 'GitHub\r\nNow',
      failure: null,
    })
    expect(descriptionBodyOf('Old', changed.state, key)).toBe('GitHub\r\nNow')
    const second = submitDescriptionEdit(changed.state, key)
    expect(second.start).toEqual({ id: 2, kind: 'Save', body: 'Mine', expectedBody: 'GitHub\r\nNow' })
    const done = settleDescriptionEdit(second.state, succeeded(second.start!, { _tag: 'Done' }))
    expect(done.state.editor).toBeNull()
    expect(descriptionBodyOf('Old', done.state, key)).toBe('Mine')
  })

  it('keeps the editor and text on failure with the reason', () => {
    const opened = openDescriptionEditor(initialDescriptionEditState, key, 'Old')
    const typed = edited(opened, 'Mine')
    const submitted = submitDescriptionEdit(typed, key)
    const failed = settleDescriptionEdit(
      submitted.state,
      succeeded(submitted.start!, { _tag: 'NotPermitted', message: 'Your GitHub permissions do not let you edit #7.' }),
    )
    expect(descriptionEditorOf(failed.state, key)).toMatchObject({
      body: 'Mine',
      expectedBody: 'Old',
      failure: 'Your GitHub permissions do not let you edit #7.',
    })
    expect(failed.state.draft).toBeNull()
    expect(descriptionBodyOf('Old', failed.state, key)).toBe('Old')
  })

  it('sends two quick ticks one after the other, each compared with the body the previous one left', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    expect(first.start).toEqual({ id: 1, kind: 'Tick', body: '- [x] One\n- [ ] Two\n', expectedBody: base })
    const afterFirst = first.state
    const secondOffset = afterFirst.draft!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(afterFirst, key, base, true, secondOffset, true)
    expect(second.start).toBeNull()
    expect(second.state.writes).toHaveLength(2)
    expect(descriptionBodyOf(base, second.state, key)).toBe('- [x] One\n- [x] Two\n')

    const firstDone = settleDescriptionEdit(second.state, succeeded(first.start!, { _tag: 'Done' }))
    expect(firstDone.start).toEqual({
      id: 2,
      kind: 'Tick',
      body: '- [x] One\n- [x] Two\n',
      expectedBody: '- [x] One\n- [ ] Two\n',
    })
    expect(descriptionBodyOf(base, firstDone.state, key)).toBe('- [x] One\n- [x] Two\n')
    const secondDone = settleDescriptionEdit(firstDone.state, succeeded(firstDone.start!, { _tag: 'Done' }))
    expect(secondDone.start).toBeNull()
    expect(secondDone.state.writes).toEqual([])
    expect(descriptionBodyOf(base, secondDone.state, key)).toBe('- [x] One\n- [x] Two\n')
  })

  it('puts the box back and says why when a tick fails, keeping earlier successful ticks', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    const firstDone = settleDescriptionEdit(first.state, succeeded(first.start!, { _tag: 'Done' }))
    const secondOffset = firstDone.state.draft!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(firstDone.state, key, base, true, secondOffset, true)
    const refused = settleDescriptionEdit(second.state, succeeded(second.start!, { _tag: 'Blocked', message: 'The branch is protected.' }))
    expect(descriptionBodyOf(base, refused.state, key)).toBe('- [x] One\n- [ ] Two\n')
    expect(refused.state.writes).toEqual([])
    expect(descriptionNoticeOf(refused.state, key)).toEqual({ _tag: 'Failed', message: 'The branch is protected.' })
  })

  it('shows the forge text and warns on a tick ChangedOnForge, dropping queued ticks without overwriting', () => {
    const base = '- [ ] One\n- [ ] Two\n'
    const first = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    const secondOffset = first.state.draft!.body.indexOf('- [ ] Two') + 2
    const second = clickedDescriptionTask(first.state, key, base, true, secondOffset, true)
    const changed = settleDescriptionEdit(second.state, succeeded(first.start!, { _tag: 'ChangedOnForge', current: '- [ ] One\n- [x] Two\n' }))
    expect(changed.start).toBeNull()
    expect(changed.state.writes).toEqual([])
    expect(descriptionBodyOf(base, changed.state, key)).toBe('- [ ] One\n- [x] Two\n')
    expect(descriptionNoticeOf(changed.state, key)).toEqual({ _tag: 'ChangedOnForge' })
  })

  it('ignores a stale answer for another pull request and never lends one pull request’s text to another', () => {
    const base = '- [ ] One\n'
    const ticked = clickedDescriptionTask(initialDescriptionEditState, key, base, true, 2, true)
    const otherOpened = openDescriptionEditor(ticked.state, otherKey, 'Other body')
    const stale = settleDescriptionEdit(otherOpened, succeeded(ticked.start!, { _tag: 'Done' }))
    expect(stale.state).toBe(otherOpened)
    expect(descriptionEditorOf(stale.state, otherKey)?.body).toBe('Other body')
    expect(descriptionEditorOf(stale.state, key)).toBeNull()
    expect(descriptionBodyOf('Other detail body', stale.state, otherKey)).toBe('Other detail body')
  })
})
