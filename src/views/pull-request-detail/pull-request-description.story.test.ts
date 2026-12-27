import { Story } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { EditPullRequestDescription } from './description-edit-commands.ts'
import { DescriptionMessage } from './description-edit-message.ts'
import { descriptionBodyOf, descriptionEditorOf } from './description-edit-state.ts'
import { PullRequestDetailPanel, ReadPullRequestPanelParams } from './pull-request-detail-panel.ts'
import { gotDescriptionMessage, PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const otherKey = pullRequestTargetKey(otherTarget)
const detail = makePullRequestDetail({ number: 7, title: 'Add the merge queue', body: 'Body seven' })
const otherDetail = makePullRequestDetail({ number: 8, title: 'Another pull request', body: 'Body eight' })

const storyWith = (shown = detail) =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(shown), linkedThreads: [] })
  })

describe('description on a moving panel', () => {
  it.effect('keeps one pull request’s typed text out of another and ignores its late write answers', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: target })))
      s.send(gotDescriptionMessage(DescriptionMessage.Typed({ pullRequest: target, text: 'Mine seven' })))
      s.send(gotDescriptionMessage(DescriptionMessage.Submitted({ pullRequest: target }))).expectExact(
        EditPullRequestDescription.make({ pullRequest: target, writeId: 1, body: 'Mine seven', expectedBody: 'Body seven' }),
      )

      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
      settleDetailReads(s, { detail: makeFoundDetailPage(otherDetail), linkedThreads: [] })
      expect(s.model.target?.number).toBe(8)
      expect(descriptionEditorOf(s.model.description, otherKey)).toBeNull()
      expect(descriptionBodyOf(otherDetail.body, s.model.description, otherKey)).toBe('Body eight')

      s.send(gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest: otherTarget })))
      expect(descriptionEditorOf(s.model.description, otherKey)).toMatchObject({
        body: 'Body eight',
        expectedBody: 'Body eight',
      })

      s.resolve(
        EditPullRequestDescription,
        gotDescriptionMessage(
          DescriptionMessage.SucceededEdit({
            pullRequest: target,
            writeId: 1,
            body: 'Mine seven',
            expectedBody: 'Body seven',
            output: { _tag: 'Done' },
          }),
        ),
      )
      expect(descriptionEditorOf(s.model.description, otherKey)).toMatchObject({
        body: 'Body eight',
        expectedBody: 'Body eight',
        failure: null,
      })
      expect(descriptionBodyOf(otherDetail.body, s.model.description, otherKey)).toBe('Body eight')
    }),
  )
})
