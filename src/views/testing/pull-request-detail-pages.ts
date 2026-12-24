import type { Steps } from '@effect/ui/testing'
import { IslandEvents } from '@notrecode/web-plugin'
import { DateTime } from 'effect'
import type { PullRequestChecksOutput } from '../../contracts/pull-request-checks-contract.ts'
import type { PullRequestDetailOutput } from '../../contracts/pull-request-detail-contract.ts'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import { makePullRequestChecks } from '../../domain/pull-request-checks.ts'
import type { PullRequestActivity } from '../../domain/pull-request-activity.ts'
import type { PullRequestCheck } from '../../domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import type { LinkedThread } from '../../domain/thread-pull-request-link.ts'
import {
  ReadPullRequestActivity,
  ReadPullRequestChecks,
  ReadPullRequestDetail,
  ReadPullRequestLinkedThreads,
  RestoreReviewDrafts,
} from '../pull-request-detail/pull-request-detail-panel.ts'
import type { PullRequestDetailPanel } from '../pull-request-detail/pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { tabTitleOf } from '../pull-request-detail/pull-request-detail-view.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import { noReviewDrafts } from '../pull-request-review/review-drafts-change.ts'
import type { ReviewDrafts } from '../pull-request-review/pull-request-review-message.ts'
import { reviewing } from '../pull-request-review/review-context.ts'
import type { PullRequestActivityPage } from '../queries/get-pull-request-activity.ts'
import type { PullRequestChecksPage, PullRequestChecksUnreadable } from '../queries/get-pull-request-checks.ts'
import type { PullRequestDetailPage, PullRequestDetailUnreadable } from '../queries/get-pull-request-detail.ts'
import type { PullRequestLinkedThreadsUnreadable } from '../queries/list-pull-request-linked-threads.ts'
import { FIXTURE_HEAD_SHA, makePullRequestActivity } from '../../testing/pull-request-fixtures.ts'
import { PAGE_RECEIVED_AT } from './pull-request-list-pages.ts'

export const GITHUB_CAPABILITIES: ForgeCapabilities = { actions: ['merge', 'ready', 'close', 'reopen'], mergeMethods: ['merge', 'squash', 'rebase'] }

export const makeFoundDetailPage = (
  detail: PullRequestDetail,
  receivedAtMillis: number = PAGE_RECEIVED_AT,
  capabilities: ForgeCapabilities = GITHUB_CAPABILITIES,
): PullRequestDetailPage => ({
  answer: {
    _tag: 'Found',
    detail,
    forgeName: 'GitHub',
    capabilities,
    fetchedAt: DateTime.makeUnsafe(receivedAtMillis),
  },
  receivedAtMillis,
})

export const makeDetailOutcomePage = (answer: PullRequestDetailOutput): PullRequestDetailPage => ({ answer, receivedAtMillis: PAGE_RECEIVED_AT })

export const makeFoundChecksPage = (
  checks: ReadonlyArray<PullRequestCheck>,
  headSha = FIXTURE_HEAD_SHA,
  fetchedAtMillis: number = PAGE_RECEIVED_AT,
): PullRequestChecksPage => ({
  answer: { _tag: 'Found', checks: makePullRequestChecks(headSha, checks), fetchedAt: DateTime.makeUnsafe(fetchedAtMillis) },
  receivedAtMillis: PAGE_RECEIVED_AT,
})

export const makeChecksOutcomePage = (answer: PullRequestChecksOutput): PullRequestChecksPage => ({ answer, receivedAtMillis: PAGE_RECEIVED_AT })

export interface DetailPanelReads {
  readonly detail: PullRequestDetailPage | PullRequestDetailUnreadable
  readonly checks?: PullRequestChecksPage | PullRequestChecksUnreadable
  readonly linkedThreads?: ReadonlyArray<LinkedThread> | PullRequestLinkedThreadsUnreadable
  readonly activity?: PullRequestActivity | undefined
  readonly drafts?: ReviewDrafts | undefined
  readonly setAsideAs?: string | null | undefined
}

const settleOpenedReview = <S extends Steps.Steps<typeof PullRequestDetailPanel>>(s: S, reads: DetailPanelReads): S => {
  const pending = (name: string) => s.pending.some(entry => entry.command.name === name)
  const withActivity = pending('pr-cockpit/ReadPullRequestActivity') ? settleActivityRead(s, reads.activity) : s
  return pending('pr-cockpit/RestoreReviewDrafts') ? settleDraftsRestored(withActivity, reads.drafts, reads.setAsideAs ?? null) : withActivity
}

export const settleDetailReads = <S extends Steps.Steps<typeof PullRequestDetailPanel>>(s: S, reads: DetailPanelReads): S => {
  const threads = reads.linkedThreads ?? []
  const { detail } = reads
  const headSha = 'answer' in detail && detail.answer._tag === 'Found' ? detail.answer.detail.headSha : undefined
  const checks = reads.checks ?? makeFoundChecksPage([], headSha)
  const withThreads =
    '_tag' in threads
      ? s.resolve(ReadPullRequestLinkedThreads, PullRequestDetailPanelMessage.FailedReadPullRequestLinkedThreads({ failure: threads }))
      : s.resolve(ReadPullRequestLinkedThreads, PullRequestDetailPanelMessage.SucceededReadPullRequestLinkedThreads({ output: { threads } }))
  const withChecks =
    '_tag' in checks
      ? withThreads.resolve(ReadPullRequestChecks, PullRequestDetailPanelMessage.FailedReadPullRequestChecks({ failure: checks }))
      : withThreads.resolve(ReadPullRequestChecks, PullRequestDetailPanelMessage.SucceededReadPullRequestChecks({ page: checks }))
  const settledReads: DetailPanelReads =
    reads.activity !== undefined || headSha === undefined ? reads : { ...reads, activity: makePullRequestActivity({ headSha }) }
  if ('_tag' in detail) {
    return settleOpenedReview(
      withChecks.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.FailedReadPullRequestDetail({ failure: detail })),
      settledReads,
    )
  }
  const title = tabTitleOf(detail)
  const read = withChecks.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: detail }))
  const titled = title === null || read.current.emitted.length === 0 ? read : read.emitted(IslandEvents.TitleChanged({ title }))
  return settleOpenedReview(titled, settledReads)
}

export const makeFoundActivityPage = (activity: PullRequestActivity, fetchedAtMillis: number = PAGE_RECEIVED_AT): PullRequestActivityPage => ({
  answer: { _tag: 'Found', activity, fetchedAt: DateTime.makeUnsafe(fetchedAtMillis) },
  receivedAtMillis: PAGE_RECEIVED_AT,
})

export const settleActivityRead = <S extends Steps.Steps<typeof PullRequestDetailPanel>>(s: S, activity: PullRequestActivity = makePullRequestActivity()): S =>
  s.resolve(ReadPullRequestActivity, PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({ page: makeFoundActivityPage(activity) }))

export const settleDraftsRestored = <S extends Steps.Steps<typeof PullRequestDetailPanel>>(
  s: S,
  drafts: ReviewDrafts = noReviewDrafts,
  setAsideAs: string | null = null,
): S => s.resolve(RestoreReviewDrafts, reviewing(ReviewMessage.RestoredDrafts({ drafts, setAsideAs })))
