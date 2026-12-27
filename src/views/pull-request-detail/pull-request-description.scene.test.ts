import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import type { PullRequestTextEditOutput } from '../../contracts/pull-request-text-edit-contract.ts'
import { pullRequestTargetKey, PullRequestTarget } from '../../domain/pull-request-target.ts'
import { makePullRequestActivity, makePullRequestComment, makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import type { PullRequestDetailOverrides } from '../../testing/pull-request-fixtures.ts'
import { makeFoundDetailPage, settleActivityRead, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { EditPullRequestDescription } from './description-edit-commands.ts'
import { DescriptionMessage } from './description-edit-message.ts'
import { PullRequestDetailPanel, ReadPullRequestDetail, ReadPullRequestPanelParams } from './pull-request-detail-panel.ts'
import { gotDescriptionMessage, PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'

const target = makePullRequestTarget(7)
const detailTimer = `pull-request-detail-timer:${JSON.stringify(pullRequestTargetKey(target))}`

const detailOf = (overrides: PullRequestDetailOverrides = {}) =>
  makePullRequestDetail({ number: 7, title: 'Add the merge queue', body: 'Original description', ...overrides })

const sceneWith = (detail = detailOf(), activity = makePullRequestActivity({ headSha: detail.headSha })) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail), linkedThreads: [], activity })
  })

type Scene = Effect.Success<ReturnType<typeof sceneWith>>

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const tab = (name: string | RegExp) => HtmlLocator.role('tab', { name })
const textbox = () => HtmlLocator.role('textbox', { name: 'Pull request description' })
const section = (name = 'Description') => HtmlLocator.role('region', { name })
const description = Locator.attr('data-pr-description')
const editor = Locator.attr('data-pr-description-editor')
const taskCheckbox = HtmlLocator.role('checkbox', { name: 'Toggle task' })
const nthCheckbox = (index: number): Locator.Locator => ({
  description: `Toggle task checkbox ${index + 1}`,
  all: root => Locator.all(root, taskCheckbox).slice(index, index + 1),
})
const descriptionTextOf = (s: Scene) =>
  s
    .all(description)
    .map(node => Locator.textOf(node))
    .join('')

const WriteArgs = Schema.Struct({
  pullRequest: PullRequestTarget,
  writeId: Schema.Int,
  body: Schema.String,
  expectedBody: Schema.String,
})
const decodeWriteArgs = Schema.decodeUnknownSync(WriteArgs)

const pendingWrite = (s: Scene) => {
  const entries = s.pending.filter(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')
  expect(entries).toHaveLength(1)
  const entry = entries[0]
  if (entry === undefined) {
    throw new Error('no pending description write')
  }
  return decodeWriteArgs(entry.command.args)
}

const answerWrite = (s: Scene, output: PullRequestTextEditOutput) => {
  const args = pendingWrite(s)
  return s.resolve(
    EditPullRequestDescription,
    gotDescriptionMessage(
      DescriptionMessage.SucceededEdit({
        pullRequest: args.pullRequest,
        writeId: args.writeId,
        body: args.body,
        expectedBody: args.expectedBody,
        output,
      }),
    ),
  )
}

const failWrite = (s: Scene, message: string) => {
  const args = pendingWrite(s)
  return s.resolve(
    EditPullRequestDescription,
    gotDescriptionMessage(
      DescriptionMessage.FailedEdit({
        pullRequest: args.pullRequest,
        writeId: args.writeId,
        body: args.body,
        expectedBody: args.expectedBody,
        message,
      }),
    ),
  )
}

const answerDone = (s: Scene) => answerWrite(s, { _tag: 'Done' })

describe('Pull request description', () => {
  it.effect('shows the pencil and tickable boxes only with the right to edit', () =>
    Effect.gen(function* () {
      const editable = yield* sceneWith(detailOf({ body: '- [ ] One\n' }))
      editable.expect(button('Edit description')).toExist()
      editable.expect(taskCheckbox).toBeDisabled(false)

      const readOnly = yield* sceneWith(detailOf({ body: '- [ ] One\n', viewerMayEdit: false }))
      readOnly.expect(button('Edit description')).toBeAbsent()
      readOnly.expect(taskCheckbox).toBeAbsent()
      readOnly.expect(HtmlLocator.role('checkbox', { name: 'Not done' })).toBeDisabled()
    }),
  )

  it.effect('opens the editor with Write and Preview, six rows, its label and placeholder, and previews Markdown or Nothing to preview.', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: 'Original description' }))
      const opened = s
        .click(button('Edit description'))
        .expect(editor)
        .toExist()
        .expect(textbox())
        .toHaveValue('Original description')
        .expect(textbox())
        .toHaveAttribute('rows', '6')
        .expect(textbox())
        .toHaveAttribute('placeholder', 'Describe this pull request')
        .expect(textbox())
        .toHaveAttribute('aria-label', 'Pull request description')
        .expect(tab('Write'))
        .toHaveAttribute('aria-selected', 'true')
        .expect(tab('Preview'))
        .toHaveAttribute('aria-selected', 'false')
        .expect(button('Cancel'))
        .toExist()
        .expect(button('Save'))
        .toExist()
        .expect(button('Edit description'))
        .toBeAbsent()

      opened
        .type(textbox(), '**Bold** text')
        .click(tab('Preview'))
        .expect(tab('Preview'))
        .toHaveAttribute('aria-selected', 'true')
        .expect(Locator.inside(description, Locator.tag('strong')))
        .toHaveText('Bold')
        .click(tab('Write'))
        .expect(textbox())
        .toHaveValue('**Bold** text')
        .type(textbox(), '')
        .click(tab('Preview'))
        .expect(Locator.text('Nothing to preview.', { exact: true }))
        .toExist()
    }),
  )

  it.effect('saves an empty description with the button, closes, and says No description provided.', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: 'Original description' }))
      const started = s
        .click(button('Edit description'))
        .type(textbox(), '')
        .click(button('Save'))
        .expectExact(
          EditPullRequestDescription.make({
            pullRequest: target,
            writeId: 1,
            body: '',
            expectedBody: 'Original description',
          }),
        )
      const after = answerDone(started)
      after
        .expect(editor)
        .toBeAbsent()
        .expect(button('Edit description'))
        .toExist()
        .expect(Locator.inside(section(), Locator.tag('p')))
        .toHaveText('No description provided.')
    }),
  )

  it.effect('saves with the button and with Cmd/Ctrl+Enter, closing on success and showing the new text at once', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: 'Old' }))
      const first = s
        .click(button('Edit description'))
        .type(textbox(), 'First')
        .click(button('Save'))
        .expectExact(EditPullRequestDescription.make({ pullRequest: target, writeId: 1, body: 'First', expectedBody: 'Old' }))
      const afterFirst = answerDone(first)
      afterFirst
        .expect(editor)
        .toBeAbsent()
        .expect(Locator.inside(description, Locator.tag('p')))
        .toHaveText('First')

      const meta = afterFirst
        .click(button('Edit description'))
        .type(textbox(), 'Second')
        .keydown(textbox(), 'Enter', { meta: true })
        .expectExact(EditPullRequestDescription.make({ pullRequest: target, writeId: 2, body: 'Second', expectedBody: 'First' }))
      const afterMeta = answerDone(meta)
      const ctrl = afterMeta
        .click(button('Edit description'))
        .type(textbox(), 'Third')
        .keydown(textbox(), 'Enter', { ctrl: true })
        .expectExact(EditPullRequestDescription.make({ pullRequest: target, writeId: 3, body: 'Third', expectedBody: 'Second' }))
      answerDone(ctrl)
        .expect(editor)
        .toBeAbsent()
        .expect(Locator.inside(description, Locator.tag('p')))
        .toHaveText('Third')
    }),
  )

  it.effect('cancels with Cancel and Escape, and ignores Escape while saving', () =>
    Effect.gen(function* () {
      const first = yield* sceneWith()
      first
        .click(button('Edit description'))
        .type(textbox(), 'Draft')
        .click(button('Cancel'))
        .expect(editor)
        .toBeAbsent()
        .expect(Locator.inside(description, Locator.tag('p')))
        .toHaveText('Original description')

      const second = yield* sceneWith()
      second.click(button('Edit description')).type(textbox(), 'Draft').keydown(textbox(), 'Escape').expect(editor).toBeAbsent()

      const third = yield* sceneWith()
      const saving = third
        .click(button('Edit description'))
        .type(textbox(), 'Saving text')
        .click(button('Save'))
        .expect(button('Saving...'))
        .toBeDisabled()
        .expect(button('Cancel'))
        .toBeDisabled()
        .expect(button('Save'))
        .toBeAbsent()
      saving.expect(textbox()).toBeDisabled()
      const stillSaving = saving
        .keydown(editor, 'Escape')
        .expect(editor)
        .toExist()
        .expect(textbox())
        .toHaveValue('Saving text')
        .expect(button('Saving...'))
        .toExist()
      answerDone(stillSaving).expect(editor).toBeAbsent()
    }),
  )

  it.effect('closes without a write for an untouched CRLF text, and keeps the exact original expectedBody when edited', () =>
    Effect.gen(function* () {
      const crlf = 'Line one\r\nLine two\r\n'
      const untouched = yield* sceneWith(detailOf({ body: crlf }))
      const opened = untouched.click(button('Edit description')).expect(textbox()).toHaveValue('Line one\nLine two\n')
      opened.click(button('Save')).expect(editor).toBeAbsent()
      expect(opened.pending.some(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')).toBe(false)

      const edited = yield* sceneWith(detailOf({ body: crlf }))
      const started = edited
        .click(button('Edit description'))
        .type(textbox(), 'Line one\nLine two changed\n')
        .click(button('Save'))
        .expectExact(
          EditPullRequestDescription.make({
            pullRequest: target,
            writeId: 1,
            body: 'Line one\nLine two changed\n',
            expectedBody: crlf,
          }),
        )
      answerDone(started).expect(editor).toBeAbsent()
    }),
  )

  it.effect('keeps the editor and typed text on failure, saying Could not save the description and why', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith()
      const started = s.click(button('Edit description')).type(textbox(), 'Mine').click(button('Save'))
      const refused = answerWrite(started, { _tag: 'NotPermitted', message: 'Your GitHub permissions do not let you edit #7.' })
      refused
        .expect(editor)
        .toExist()
        .expect(textbox())
        .toHaveValue('Mine')
        .expect(Locator.attr('data-pr-description-failure'))
        .toHaveText('Could not save the description: Your GitHub permissions do not let you edit #7.')
        .expect(button('Save'))
        .toBeDisabled(false)

      const lost = yield* sceneWith()
      const lostStarted = lost.click(button('Edit description')).type(textbox(), 'Mine').click(button('Save'))
      failWrite(lostStarted, 'the connection dropped')
        .expect(editor)
        .toExist()
        .expect(textbox())
        .toHaveValue('Mine')
        .expect(Locator.attr('data-pr-description-failure'))
        .toHaveText('Could not save the description: the connection dropped')
    }),
  )

  it.effect('on ChangedOnForge keeps the typed text, shows the warning and present text, then saves again compared with it', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: 'Old' }))
      const started = s.click(button('Edit description')).type(textbox(), 'Mine').click(button('Save'))
      const changed = answerWrite(started, { _tag: 'ChangedOnForge', current: 'GitHub **changed** text' })
      changed
        .expect(editor)
        .toExist()
        .expect(Locator.attr('data-pr-description-changed'))
        .toExist()
        .expect(Locator.attr('data-pr-description-changed'))
        .toHaveText(/This description changed on GitHub\./u)
        .expect(Locator.attr('data-pr-description-current'))
        .toHaveText(/GitHub changed text/u)
        .expect(textbox())
        .toHaveValue('Mine')
        .expect(button('Save'))
        .toBeDisabled(false)

      const second = changed.click(button('Save')).expectExact(
        EditPullRequestDescription.make({
          pullRequest: target,
          writeId: 2,
          body: 'Mine',
          expectedBody: 'GitHub **changed** text',
        }),
      )
      answerDone(second)
        .expect(editor)
        .toBeAbsent()
        .expect(Locator.inside(description, Locator.tag('p')))
        .toHaveText('Mine')
    }),
  )

  it.effect('keeps the typed text and the expected original across a refresh while the editor is open', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: 'Original' }))
      const typed = s.click(button('Edit description')).type(textbox(), 'Typed by hand')
      const refreshed = typed
        .subscription(detailTimer, PullRequestDetailPanelMessage.TickedDetailTimer())
        .expectExact(ReadPullRequestDetail.make({ pullRequest: target }))
        .resolve(
          ReadPullRequestDetail,
          PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({
            page: makeFoundDetailPage(detailOf({ body: 'Changed on GitHub' })),
          }),
        )
      refreshed.expect(editor).toExist().expect(textbox()).toHaveValue('Typed by hand')
      const started = refreshed
        .click(button('Save'))
        .expectExact(EditPullRequestDescription.make({ pullRequest: target, writeId: 1, body: 'Typed by hand', expectedBody: 'Original' }))
      answerDone(started).expect(editor).toBeAbsent()
    }),
  )

  it.effect('ticks at once, writes the whole text, and sends two quick ticks one after the other compared with what the first left', () =>
    Effect.gen(function* () {
      const base = '- [ ] One\n- [ ] Two\n'
      const s = yield* sceneWith(detailOf({ body: base }))
      const first = s
        .click(nthCheckbox(0))
        .expectExact(
          EditPullRequestDescription.make({
            pullRequest: target,
            writeId: 1,
            body: '- [x] One\n- [ ] Two\n',
            expectedBody: base,
          }),
        )
        .expect(nthCheckbox(0))
        .toBeChecked(true)
      const second = first.click(nthCheckbox(1)).expect(nthCheckbox(0)).toBeChecked(true).expect(nthCheckbox(1)).toBeChecked(true)
      expect(second.pending.filter(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')).toHaveLength(1)

      const firstDone = answerDone(second)
      firstDone.expectExact(
        EditPullRequestDescription.make({
          pullRequest: target,
          writeId: 2,
          body: '- [x] One\n- [x] Two\n',
          expectedBody: '- [x] One\n- [ ] Two\n',
        }),
      )
      const secondDone = answerDone(firstDone)
      secondDone.expect(nthCheckbox(0)).toBeChecked(true).expect(nthCheckbox(1)).toBeChecked(true)

      const refreshed = secondDone
        .subscription(detailTimer, PullRequestDetailPanelMessage.TickedDetailTimer())
        .expectExact(ReadPullRequestDetail.make({ pullRequest: target }))
        .resolve(
          ReadPullRequestDetail,
          PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({
            page: makeFoundDetailPage(detailOf({ body: '- [x] One\n- [x] Two\n' })),
          }),
        )
      refreshed.expect(nthCheckbox(0)).toBeChecked(true).expect(nthCheckbox(1)).toBeChecked(true)
    }),
  )

  it.effect('puts the box back and says so when a tick is refused', () =>
    Effect.gen(function* () {
      const base = '- [ ] One\n'
      const s = yield* sceneWith(detailOf({ body: base }))
      const ticked = s
        .click(nthCheckbox(0))
        .expect(nthCheckbox(0))
        .toBeChecked(true)
        .expectExact(
          EditPullRequestDescription.make({
            pullRequest: target,
            writeId: 1,
            body: '- [x] One\n',
            expectedBody: base,
          }),
        )
      const refused = answerWrite(ticked, { _tag: 'Blocked', message: 'The branch is protected.' })
      refused
        .expect(nthCheckbox(0))
        .toBeChecked(false)
        .expect(Locator.attr('data-pr-description-notice'))
        .toHaveText('Could not save the description: The branch is protected.')
    }),
  )

  it.effect('on a tick ChangedOnForge puts the box back, warns, shows the new text and writes nothing more', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: '- [ ] One\n' }))
      const ticked = s.click(nthCheckbox(0)).expect(nthCheckbox(0)).toBeChecked(true)
      const changed = answerWrite(ticked, { _tag: 'ChangedOnForge', current: '- [ ] One\n- [ ] Added on GitHub\n' })
      changed
        .expect(Locator.attr('data-pr-description-notice'))
        .toHaveAttribute('data-pr-description-notice', 'changed')
        .expect(Locator.attr('data-pr-description-notice'))
        .toHaveText(/The description changed on GitHub\./u)
        .expect(nthCheckbox(0))
        .toBeChecked(false)
      expect(descriptionTextOf(changed)).toContain('One')
      expect(descriptionTextOf(changed)).toContain('Added on GitHub')
      expect(changed.pending.some(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')).toBe(false)
    }),
  )

  it.effect('keeps boxes disabled in the editor preview, re-enables them after Cancel, and leaves comment boxes disabled', () =>
    Effect.gen(function* () {
      const s = yield* sceneWith(detailOf({ body: '- [ ] One\n' }))
      const opened = s
        .click(button('Edit description'))
        .click(tab('Preview'))
        .expect(HtmlLocator.role('checkbox', { name: 'Not done' }))
        .toBeDisabled()
        .expect(taskCheckbox)
        .toBeAbsent()
      opened.click(button('Cancel')).expect(taskCheckbox).toBeDisabled(false)

      const detail = detailOf({ body: 'Description' })
      const activity = makePullRequestActivity({
        headSha: detail.headSha,
        comments: [makePullRequestComment({ id: 'comment-1', body: '- [ ] Comment task' })],
      })
      const withComment = yield* sceneWith(detail, activity)
      const conversation = settleActivityRead(withComment.click(button('Conversation')), activity)
      expect(conversation.all(Locator.attr('data-pr-remark')).length).toBeGreaterThan(0)
      conversation
        .expect(Locator.inside(Locator.attr('data-pr-remark', 'comment-1'), HtmlLocator.role('checkbox', { name: 'Not done' })))
        .toBeDisabled()
        .expect(taskCheckbox)
        .toBeAbsent()
    }),
  )
})
