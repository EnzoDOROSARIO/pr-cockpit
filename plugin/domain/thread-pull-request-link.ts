import { Schema } from 'effect'
import type { DateTime } from 'effect'
import { PullRequestMergeFacts } from './pull-request-detail.ts'
import type { PullRequestDetail } from './pull-request-detail.ts'
import { PullRequestTarget } from './pull-request-target.ts'
import { ChecksState, Mergeability, PullRequestAuthor, PullRequestChangeSize, PullRequestState, ReviewDecision } from './pull-request.ts'

/**
 * A NOTREcode thread's links to pull requests, in forge-neutral terms: which pull requests a thread works on, how each
 * came to be linked (by the person, or found from the thread's branch), and the last facts read about each. The server
 * keeps them in its link store; the thread panel, the thread header and the thread list's row badges show them. Like
 * every module under plugin/domain/, it imports from `effect` only what the NOTREcode page lends a prebuilt island.
 */

/** A NOTREcode thread's id, as `threads.list` answers it. */
export const ThreadId = Schema.NonEmptyString.pipe(Schema.brand('ThreadId'))
export type ThreadId = typeof ThreadId.Type

/** How a link came to be: the person linked it (`manual`), or the sweep found it from the thread's branch (`branch`). */
export const PullRequestLinkSource = Schema.Literals(['manual', 'branch'])
export type PullRequestLinkSource = typeof PullRequestLinkSource.Type

/**
 * What the last read of a linked pull request found: the facts a thread row, the badge and the status line draw. It is
 * built from a full detail read (`snapshotOfPullRequestDetail`), so its merge facts let a view work out the next action.
 */
export const PullRequestSnapshot = Schema.Struct({
  title: Schema.String,
  state: PullRequestState,
  isDraft: Schema.Boolean,
  /** `null` when the account that opened it no longer exists. */
  author: Schema.NullOr(PullRequestAuthor),
  headBranch: Schema.String,
  baseBranch: Schema.String,
  checksState: ChecksState,
  reviewDecision: ReviewDecision,
  mergeability: Mergeability,
  /**
   * The head commit's full id, which a merge from the thread panel is pinned to. Left out of a snapshot saved before PR
   * Cockpit kept it, until the next read: the thread panel offers no Merge until then.
   */
  headSha: Schema.optionalKey(Schema.String),
  /** `null` when the forge did not report the size. */
  changeSize: Schema.NullOr(PullRequestChangeSize),
  merge: PullRequestMergeFacts,
  updatedAt: Schema.DateTimeUtcFromString,
  /** When it was closed or merged; `null` while open. */
  closedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  /** When the forge was read for this snapshot. */
  syncedAt: Schema.DateTimeUtcFromString,
})
export type PullRequestSnapshot = typeof PullRequestSnapshot.Type

/** One pull request linked to one thread, and what was last read about it (`null` until the first read). */
export const ThreadPullRequestLink = Schema.Struct({
  threadId: ThreadId,
  pullRequest: PullRequestTarget,
  /** The pull request's page on the forge. */
  url: Schema.String,
  source: PullRequestLinkSource,
  linkedAt: Schema.DateTimeUtcFromString,
  snapshot: Schema.NullOr(PullRequestSnapshot),
})
export type ThreadPullRequestLink = typeof ThreadPullRequestLink.Type

/**
 * A thread linked to a pull request, as the Pull request panel names where Fix checks and Resolve conflicts hand over:
 * the thread, its title, and when the pull request was linked to it.
 */
export const LinkedThread = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  linkedAt: Schema.DateTimeUtcFromString,
})
export type LinkedThread = typeof LinkedThread.Type

/** The snapshot a fresh detail read gives, stamped with when the forge was read. A merged pull request's `closedAt` is its merge time. */
export const snapshotOfPullRequestDetail = (detail: PullRequestDetail, syncedAt: DateTime.Utc): PullRequestSnapshot => ({
  title: detail.title,
  state: detail.state,
  isDraft: detail.isDraft,
  author: detail.author,
  headBranch: detail.headBranch,
  baseBranch: detail.baseBranch,
  checksState: detail.checksState,
  reviewDecision: detail.reviewDecision,
  mergeability: detail.mergeability,
  headSha: detail.headSha,
  changeSize: detail.changeSize,
  merge: detail.merge,
  updatedAt: detail.updatedAt,
  closedAt: detail.closedAt ?? detail.mergedAt,
  syncedAt,
})
