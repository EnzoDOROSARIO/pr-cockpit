import { HtmlCommand } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import { EditPullRequestDescription } from './description-edit-commands.ts'
import { FocusDescriptionEditIfFree } from './description-edit-focus.ts'
import { DescriptionMessage } from './description-edit-message.ts'
import { descriptionBodyOf, descriptionEditorOf, descriptionEntryOf, descriptionNoticeOf, initialDescriptionEditState } from './description-edit-state.ts'
import { PullRequestDetailPanel, ReadPullRequestDetail, ReadPullRequestPanelParams } from './pull-request-detail-panel.ts'
import { gotDescriptionMessage, PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const key = pullRequestTargetKey(target)
const otherKey = pullRequestTargetKey(otherTarget)
const detail = makePullRequestDetail({ number: 7, title: 'Add the merge queue', body: 'Body seven' })
const otherDetail = makePullRequestDetail({ number: 8, title: 'Another pull request', body: 'Body eight' })

const storyWith = (shown = detail) =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(shown), linkedThreads: [] })
  })

const typed = (pullRequest: typeof target, text: string) =>
  PullRequestDetailPanelMessage.GotReviewMessage({
    message: ReviewMessage.TypedText({
      field: { _tag: 'Description', key: pullRequestTargetKey(pullRequest) },
      text,
      localPeople: [],
      composing: false,
    }),
  })

describe('description on a moving panel', () => {
  it.effect('keeps one pull request’s typed text out of another and keeps its failure readable on return', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: target }))).resolve(HtmlCommand.Focus, { found: true })
      s.send(typed(target, 'Mine seven'))
      s.send(gotDescriptionMessage(DescriptionMessage.Submitted({ pullRequest: target }))).expectExact(
        EditPullRequestDescription.make({ pullRequest: target, writeId: 1, body: 'Mine seven', expectedBody: 'Body seven' }),
      )

      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
      settleDetailReads(s, { detail: makeFoundDetailPage(otherDetail), linkedThreads: [] })
      expect(s.model.target?.number).toBe(8)
      expect(descriptionEditorOf(s.model.description, key)?.body).toBe('Mine seven')
      expect(descriptionEditorOf(s.model.description, otherKey)).toBeNull()
      expect(descriptionBodyOf(otherDetail.body, s.model.description, otherKey)).toBe('Body eight')

      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: otherTarget }))).resolve(HtmlCommand.Focus, { found: true })
      s.send(typed(otherTarget, 'Mine eight'))
      expect(descriptionEditorOf(s.model.description, otherKey)).toMatchObject({ body: 'Mine eight', expectedBody: 'Body eight' })
      expect(descriptionEditorOf(s.model.description, key)?.body).toBe('Mine seven')

      s.resolve(
        EditPullRequestDescription,
        gotDescriptionMessage(
          DescriptionMessage.SucceededEdit({
            pullRequest: target,
            writeId: 1,
            body: 'Mine seven',
            expectedBody: 'Body seven',
            output: { _tag: 'Blocked', message: 'Seven refused.' },
          }),
        ),
      )
      expect(descriptionEditorOf(s.model.description, key)).toMatchObject({ body: 'Mine seven', failure: 'Seven refused.' })
      expect(descriptionEditorOf(s.model.description, otherKey)).toMatchObject({ body: 'Mine eight', failure: null })

      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
      settleDetailReads(s, { detail: makeFoundDetailPage(detail), linkedThreads: [] })
      expect(descriptionEditorOf(s.model.description, key)).toMatchObject({ body: 'Mine seven', failure: 'Seven refused.' })
      expect(descriptionBodyOf(otherDetail.body, s.model.description, otherKey)).toBe('Body eight')
    }),
  )

  it.effect('keeps queued ticks for one pull request sent to it while another is shown and ticked', () =>
    Effect.gen(function* () {
      const base = '- [ ] One\n- [ ] Two\n'
      const s = yield* storyWith(makePullRequestDetail({ number: 7, title: 'Add the merge queue', body: base }))
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedTask({ pullRequest: target, markerOffset: 2, checked: true }))).expectExact(
        EditPullRequestDescription.make({ pullRequest: target, writeId: 1, body: '- [x] One\n- [ ] Two\n', expectedBody: base }),
      )
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedTask({ pullRequest: target, markerOffset: 12, checked: true })))
      expect(descriptionEntryOf(s.model.description, key).writes).toHaveLength(2)
      expect(s.pending.filter(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')).toHaveLength(1)

      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
      settleDetailReads(s, {
        detail: makeFoundDetailPage(makePullRequestDetail({ number: 8, title: 'Another pull request', body: '- [ ] Other\n' })),
        linkedThreads: [],
      })
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedTask({ pullRequest: otherTarget, markerOffset: 2, checked: true })))
      const pendingWrites = s.pending.filter(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription').map(entry => entry.command.args)
      expect(pendingWrites).toContainEqual(
        EditPullRequestDescription.make({ pullRequest: otherTarget, writeId: 1, body: '- [x] Other\n', expectedBody: '- [ ] Other\n' }).args,
      )
      expect(descriptionEntryOf(s.model.description, key).writes).toHaveLength(2)
      expect(s.pending.filter(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')).toHaveLength(2)

      s.resolve(
        EditPullRequestDescription,
        gotDescriptionMessage(
          DescriptionMessage.SucceededEdit({
            pullRequest: target,
            writeId: 1,
            body: '- [x] One\n- [ ] Two\n',
            expectedBody: base,
            output: { _tag: 'Done' },
          }),
        ),
      )
      const secondSeven = EditPullRequestDescription.make({
        pullRequest: target,
        writeId: 2,
        body: '- [x] One\n- [x] Two\n',
        expectedBody: '- [x] One\n- [ ] Two\n',
      })
      const otherWrite = EditPullRequestDescription.make({
        pullRequest: otherTarget,
        writeId: 1,
        body: '- [x] Other\n',
        expectedBody: '- [ ] Other\n',
      })
      expect(s.pending.some(entry => JSON.stringify(entry.command.args) === JSON.stringify(secondSeven.args))).toBe(true)
      s.resolve(
        otherWrite,
        gotDescriptionMessage(
          DescriptionMessage.SucceededEdit({
            pullRequest: otherTarget,
            writeId: 1,
            body: '- [x] Other\n',
            expectedBody: '- [ ] Other\n',
            output: { _tag: 'Done' },
          }),
        ),
      )
      s.resolve(
        secondSeven,
        gotDescriptionMessage(
          DescriptionMessage.SucceededEdit({
            pullRequest: target,
            writeId: 2,
            body: '- [x] One\n- [x] Two\n',
            expectedBody: '- [x] One\n- [ ] Two\n',
            output: { _tag: 'Done' },
          }),
        ),
      )
      expect(descriptionNoticeOf(s.model.description, key)).toBeNull()
      expect(descriptionBodyOf('- [x] Other\n', s.model.description, otherKey)).toBe('- [x] Other\n')
      expect(descriptionBodyOf(base, s.model.description, key)).toBe('- [x] One\n- [x] Two\n')
    }),
  )

  it.effect('ignores a detail read started before the save was accepted when it returns the old description', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: target }))).resolve(HtmlCommand.Focus, { found: true })
      s.send(typed(target, 'New body'))
      s.send(PullRequestDetailPanelMessage.TickedDetailTimer())
      s.send(gotDescriptionMessage(DescriptionMessage.Submitted({ pullRequest: target })))
      const done = s
        .resolve(
          EditPullRequestDescription,
          gotDescriptionMessage(
            DescriptionMessage.SucceededEdit({
              pullRequest: target,
              writeId: 1,
              body: 'New body',
              expectedBody: 'Body seven',
              output: { _tag: 'Done' },
            }),
          ),
        )
        .resolve(FocusDescriptionEditIfFree, { found: true, focused: true })
      const stale = done.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: makeFoundDetailPage(detail) }))
      expect(descriptionBodyOf('Body seven', stale.model.description, key)).toBe('New body')

      stale.send(PullRequestDetailPanelMessage.TickedDetailTimer())
      const fresh = stale.resolve(
        ReadPullRequestDetail,
        PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({
          page: makeFoundDetailPage(makePullRequestDetail({ number: 7, title: 'Add the merge queue', body: 'Body from forge' })),
        }),
      )
      expect(descriptionBodyOf('Body from forge', fresh.model.description, key)).toBe('Body from forge')
    }),
  )

  it.effect('lets nothing be edited or ticked between the switch to another pull request and its first answer', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
      expect(s.model.target?.number).toBe(8)

      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: otherTarget })))
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedTask({ pullRequest: otherTarget, markerOffset: 2, checked: true })))
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: target })))
      expect(descriptionEditorOf(s.model.description, otherKey)).toBeNull()
      expect(descriptionEditorOf(s.model.description, key)).toBeNull()
      expect(descriptionEntryOf(s.model.description, otherKey)).toEqual(
        initialDescriptionEditState.entries[otherKey] ?? descriptionEntryOf(initialDescriptionEditState, otherKey),
      )
      expect(s.pending.some(entry => entry.command.name === 'pr-cockpit/EditPullRequestDescription')).toBe(false)

      settleDetailReads(s, {
        detail: makeFoundDetailPage(makePullRequestDetail({ number: 8, title: 'Another pull request', body: '- [ ] Other\n' })),
        linkedThreads: [],
      })
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedTask({ pullRequest: otherTarget, markerOffset: 2, checked: true }))).expectExact(
        EditPullRequestDescription.make({ pullRequest: otherTarget, writeId: 1, body: '- [x] Other\n', expectedBody: '- [ ] Other\n' }),
      )
      s.resolve(
        EditPullRequestDescription,
        gotDescriptionMessage(
          DescriptionMessage.SucceededEdit({
            pullRequest: otherTarget,
            writeId: 1,
            body: '- [x] Other\n',
            expectedBody: '- [ ] Other\n',
            output: { _tag: 'Done' },
          }),
        ),
      )
    }),
  )
})
