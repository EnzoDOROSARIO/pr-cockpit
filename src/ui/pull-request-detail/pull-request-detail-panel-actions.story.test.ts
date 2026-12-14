import { Story } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { PullRequestAction } from '../../../plugin/domain/pull-request-action.ts'
import type { PullRequestCheck } from '../../../plugin/domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../../../plugin/domain/pull-request-detail.ts'
import { makePullRequestCheck, makePullRequestDetail, makePullRequestTarget } from '../../../plugin/testing/pull-request-fixtures.ts'
import { makeFoundChecksPage, makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import {
  PullRequestDetailPanel,
  ReadPullRequestChecks,
  ReadPullRequestDetail,
  ReadPullRequestLinkedThreads,
  ReadPullRequestPanelParams,
  RunPullRequestAction,
} from './pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'

const target = makePullRequestTarget(7)
const head = 'f3c2a1b0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4'
const green = makePullRequestDetail({ number: 7, title: 'Add the merge queue', headSha: head })
const squash = PullRequestAction.cases.merge.make({ method: 'squash', expectedHeadSha: head })

/** The three reads the panel runs on its pull request, in the order it runs them. */
const reads = [
  ReadPullRequestDetail.make({ pullRequest: target }),
  ReadPullRequestChecks.make({ pullRequest: target }),
  ReadPullRequestLinkedThreads.make({ pullRequest: target }),
] as const

/** A story showing `detail` with `checks`, no thread linked to it. */
const storyWith = (detail: PullRequestDetail = green, checks: ReadonlyArray<PullRequestCheck> = [makePullRequestCheck()]) =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail), checks: makeFoundChecksPage(checks, detail.headSha) })
  })

describe('PullRequestDetailPanel actions story', () => {
  it.effect('opens the merge dialog on the repository’s default method and the head shown, and refuses a method it does not allow', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(PullRequestDetailPanelMessage.ClickedMerge())
      expect(s.model.mergeDialog).toMatchObject({ pullRequest: target, headSha: head, methods: ['squash', 'rebase'], method: 'squash', submitting: false })

      s.send(PullRequestDetailPanelMessage.SelectedMergeMethod({ method: 'merge' }))
      expect(s.model.mergeDialog?.method).toBe('squash')
      s.send(PullRequestDetailPanelMessage.SelectedMergeMethod({ method: 'rebase' }))
      expect(s.model.mergeDialog?.method).toBe('rebase')
    }),
  )

  it.effect('sends one merge however often it is confirmed, opens no second dialog meanwhile, and keeps it running when the dialog closes', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(PullRequestDetailPanelMessage.ClickedMerge())
        .send(PullRequestDetailPanelMessage.SubmittedMergeForm())
        .expectExact(RunPullRequestAction.make({ pullRequest: target, action: squash }))
        .send(PullRequestDetailPanelMessage.SubmittedMergeForm())
        .expectExact(RunPullRequestAction.make({ pullRequest: target, action: squash }))
      expect(s.model.action).toEqual({ running: 'merge', outcome: null, lastAction: squash })

      s.send(PullRequestDetailPanelMessage.RequestedCloseMergeDialog())
      expect(s.model.mergeDialog).toBeNull()
      s.send(PullRequestDetailPanelMessage.ClickedMerge()).send(PullRequestDetailPanelMessage.ClickedReadyForReview())
      expect(s.model.mergeDialog).toBeNull()
      s.expectExact(RunPullRequestAction.make({ pullRequest: target, action: squash }))

      s.resolve(RunPullRequestAction, PullRequestDetailPanelMessage.SucceededRunPullRequestAction({ output: { _tag: 'Done' } }))
      expect(s.model.action).toEqual({ running: null, outcome: { _tag: 'Merged' }, lastAction: squash })
      // Whatever it answered, the pull request is read again.
      s.expectExact(...reads)
      settleDetailReads(s, { detail: makeFoundDetailPage({ ...green, state: 'merged' }) })
    }),
  )

  it.effect('sends the last action again on Retry, and reads the pull request again on Review new commits', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(PullRequestDetailPanelMessage.ClickedMerge()).send(PullRequestDetailPanelMessage.SubmittedMergeForm())
      s.resolve(RunPullRequestAction, PullRequestDetailPanelMessage.FailedRunPullRequestAction({ message: 'Lost the connection to NOTREcode' }))
      expect(s.model.action.outcome).toEqual({ _tag: 'Failed', message: 'Lost the connection to NOTREcode' })
      // A failed action is followed by a read too: it may have run before the answer was lost.
      s.expectExact(...reads)
      settleDetailReads(s, { detail: makeFoundDetailPage(green), checks: makeFoundChecksPage([makePullRequestCheck()], head) })

      s.send(PullRequestDetailPanelMessage.ClickedRetryPullRequestAction()).expectExact(RunPullRequestAction.make({ pullRequest: target, action: squash }))
      s.resolve(RunPullRequestAction, PullRequestDetailPanelMessage.SucceededRunPullRequestAction({ output: { _tag: 'HeadMoved', headSha: 'abc123' } }))
      expect(s.model.action.outcome).toEqual({ _tag: 'HeadMoved', headSha: 'abc123' })
      settleDetailReads(s, { detail: makeFoundDetailPage(green), checks: makeFoundChecksPage([makePullRequestCheck()], head) })

      s.send(PullRequestDetailPanelMessage.ClickedReviewNewCommits()).expectExact(...reads)
      expect(s.model.action.outcome).toBeNull()
      settleDetailReads(s, { detail: makeFoundDetailPage({ ...green, headSha: 'abc123' }) })
    }),
  )

  it.effect('hands nothing over when no thread links the pull request', () =>
    Effect.gen(function* () {
      const s = yield* storyWith(green, [makePullRequestCheck({ status: 'failure' })])
      s.send(PullRequestDetailPanelMessage.ClickedFixChecks()).expectNone()
      expect(s.model.action.outcome).toBeNull()
    }),
  )
})
