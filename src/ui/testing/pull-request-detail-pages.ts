import type { Steps } from '@effect/ui/testing'
import { IslandEvents } from '@notrecode/web-plugin'
import { DateTime } from 'effect'
import type { PullRequestChecksOutput } from '../../../plugin/contracts/pull-request-checks-contract.ts'
import type { PullRequestDetailOutput } from '../../../plugin/contracts/pull-request-detail-contract.ts'
import type { ForgeCapabilities } from '../../../plugin/domain/forge-capabilities.ts'
import { makePullRequestChecks } from '../../../plugin/domain/pull-request-checks.ts'
import type { PullRequestCheck } from '../../../plugin/domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../../../plugin/domain/pull-request-detail.ts'
import type { LinkedThread } from '../../../plugin/domain/thread-pull-request-link.ts'
import { ReadPullRequestChecks, ReadPullRequestDetail, ReadPullRequestLinkedThreads } from '../pull-request-detail/pull-request-detail-panel.ts'
import type { PullRequestDetailPanel } from '../pull-request-detail/pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { tabTitleOf } from '../pull-request-detail/pull-request-detail-view.ts'
import type { PullRequestChecksPage, PullRequestChecksUnreadable } from '../queries/get-pull-request-checks.ts'
import type { PullRequestDetailPage, PullRequestDetailUnreadable } from '../queries/get-pull-request-detail.ts'
import type { PullRequestLinkedThreadsUnreadable } from '../queries/list-pull-request-linked-threads.ts'
import { PAGE_RECEIVED_AT } from './pull-request-list-pages.ts'

/**
 * Detail and checks answers for the Pull request panel's stories and scenes, as the pages its reads answer: what a test
 * resolves `ReadPullRequestDetail` and `ReadPullRequestChecks` with (`settleDetailReads` resolves all three reads). A
 * page arrived at `PAGE_RECEIVED_AT` (2026-12-13 12:00 UTC) unless a test says otherwise.
 */

/** Every action and merge method GitHub has, as the GitHub strategy declares them. */
export const GITHUB_CAPABILITIES: ForgeCapabilities = { actions: ['merge', 'ready', 'close', 'reopen'], mergeMethods: ['merge', 'squash', 'rebase'] }

/** A `Found` detail page on GitHub, whose capabilities are every action and merge method GitHub has unless a test names others. */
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

/** A detail page holding any answer, such as a `NotFound` or a `SignInRequired`. */
export const makeDetailOutcomePage = (answer: PullRequestDetailOutput): PullRequestDetailPage => ({ answer, receivedAtMillis: PAGE_RECEIVED_AT })

/** A `Found` checks page of `checks` on `headSha`, rolled up with the domain rule. */
export const makeFoundChecksPage = (checks: ReadonlyArray<PullRequestCheck>, headSha = 'f3c2a1b0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4'): PullRequestChecksPage => ({
  answer: { _tag: 'Found', checks: makePullRequestChecks(headSha, checks), fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT) },
  receivedAtMillis: PAGE_RECEIVED_AT,
})

/** A checks page holding any answer. */
export const makeChecksOutcomePage = (answer: PullRequestChecksOutput): PullRequestChecksPage => ({ answer, receivedAtMillis: PAGE_RECEIVED_AT })

/** What the panel's three reads answer: each a page (the threads, for the linked threads) or the read's failure (a tagged error). */
export interface DetailPanelReads {
  readonly detail: PullRequestDetailPage | PullRequestDetailUnreadable
  /** Default: found, no check reported. */
  readonly checks?: PullRequestChecksPage | PullRequestChecksUnreadable
  /** Default: no thread links the pull request. */
  readonly linkedThreads?: ReadonlyArray<LinkedThread> | PullRequestLinkedThreadsUnreadable
}

/**
 * Resolves the panel's pending reads of its pull request (the linked threads, the checks, then the detail) with `reads`,
 * and acknowledges the tab title a found pull request with a new title sends. For a test's setup: a test of the reads
 * themselves resolves each one.
 */
export const settleDetailReads = <S extends Steps.Steps<typeof PullRequestDetailPanel>>(s: S, reads: DetailPanelReads): S => {
  const threads = reads.linkedThreads ?? []
  const checks = reads.checks ?? makeFoundChecksPage([])
  const withThreads =
    '_tag' in threads
      ? s.resolve(ReadPullRequestLinkedThreads, PullRequestDetailPanelMessage.FailedReadPullRequestLinkedThreads({ failure: threads }))
      : s.resolve(ReadPullRequestLinkedThreads, PullRequestDetailPanelMessage.SucceededReadPullRequestLinkedThreads({ output: { threads } }))
  const withChecks =
    '_tag' in checks
      ? withThreads.resolve(ReadPullRequestChecks, PullRequestDetailPanelMessage.FailedReadPullRequestChecks({ failure: checks }))
      : withThreads.resolve(ReadPullRequestChecks, PullRequestDetailPanelMessage.SucceededReadPullRequestChecks({ page: checks }))
  const { detail } = reads
  if ('_tag' in detail) {
    return withChecks.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.FailedReadPullRequestDetail({ failure: detail }))
  }
  const title = tabTitleOf(detail)
  const read = withChecks.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: detail }))
  return title === null || read.current.emitted.length === 0 ? read : read.emitted(IslandEvents.TitleChanged({ title }))
}
