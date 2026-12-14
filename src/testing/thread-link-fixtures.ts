import { DateTime } from 'effect'
import { PullRequestSnapshot, ThreadId, ThreadPullRequestLink } from '../domain/thread-pull-request-link.ts'
import { makePullRequestTarget } from './pull-request-fixtures.ts'

/**
 * Thread link test data for the server's and the views' tests: valid snapshots and links built through the domain
 * Schemas, with only what a test cares about overridden. Dates are ISO strings.
 */

/** What a test may override on a snapshot: its dates as ISO strings. */
export type PullRequestSnapshotOverrides = Partial<Omit<PullRequestSnapshot, 'updatedAt' | 'closedAt' | 'syncedAt'>> & {
  readonly updatedAt?: string
  readonly closedAt?: string | null
  readonly syncedAt?: string
}

/** An open, mergeable, unreviewed pull request with no checks, `feature-1` into `main` at `f3c2a1b…`, read at 12:00 on 2026-12-13. */
export const makePullRequestSnapshot = (overrides: PullRequestSnapshotOverrides = {}): PullRequestSnapshot => {
  const { updatedAt = '2026-12-13T10:00:00Z', closedAt = null, syncedAt = '2026-12-13T12:00:00Z', ...fields } = overrides
  return PullRequestSnapshot.make({
    title: 'Add the merge queue',
    state: 'open',
    isDraft: false,
    author: { login: 'grace', avatarUrl: 'https://avatars.example/grace' },
    headBranch: 'feature-1',
    baseBranch: 'main',
    checksState: 'none',
    reviewDecision: 'none',
    mergeability: 'mergeable',
    headSha: 'f3c2a1b0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4',
    changeSize: null,
    merge: { status: 'clean', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions: ['merge', 'ready', 'close', 'reopen'] },
    ...fields,
    updatedAt: DateTime.makeUnsafe(updatedAt),
    closedAt: closedAt === null ? null : DateTime.makeUnsafe(closedAt),
    syncedAt: DateTime.makeUnsafe(syncedAt),
  })
}

/** The thread every fixture link belongs to unless a test names another. */
export const FIXTURE_THREAD_ID = ThreadId.make('thread-1')

/** What a test may override on a link: the thread as text, the pull request by number in `octo-org/octo-repo`, dates as ISO strings. */
export interface ThreadPullRequestLinkOverrides {
  readonly threadId?: string
  readonly number?: number
  readonly source?: ThreadPullRequestLink['source']
  readonly linkedAt?: string
  readonly snapshot?: PullRequestSnapshot | null
}

/** A link of `octo-org/octo-repo#number` (`#1`) to `thread-1`, made by the person at 09:00, read with `makePullRequestSnapshot`'s defaults. */
export const makeThreadPullRequestLink = (overrides: ThreadPullRequestLinkOverrides = {}): ThreadPullRequestLink => {
  const pullRequest = makePullRequestTarget(overrides.number ?? 1)
  return ThreadPullRequestLink.make({
    threadId: ThreadId.make(overrides.threadId ?? FIXTURE_THREAD_ID),
    pullRequest,
    url: `https://${pullRequest.host}/${pullRequest.repository}/pull/${pullRequest.number}`,
    source: overrides.source ?? 'manual',
    linkedAt: DateTime.makeUnsafe(overrides.linkedAt ?? '2026-12-13T09:00:00Z'),
    snapshot: overrides.snapshot === undefined ? makePullRequestSnapshot() : overrides.snapshot,
  })
}
