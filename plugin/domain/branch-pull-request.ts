import type { DateTime } from 'effect'
import type { PullRequestListEntry } from './pull-request.ts'

/**
 * The pull request for a thread's branch: which of the pull requests whose head is that branch the sweep links to the
 * thread. A forge strategy finds the candidates (`ForgeStrategy.pullRequestForBranch`); these rules pick one and say
 * when a pull request is too old to be the thread's.
 */

/** A pull request whose head is the branch, and when it was closed or merged (`null` while open). */
export interface BranchPullRequest {
  readonly entry: PullRequestListEntry
  readonly closedAt: DateTime.Utc | null
}

const newestFirst = (left: BranchPullRequest, right: BranchPullRequest) => right.entry.createdAt.epochMilliseconds - left.entry.createdAt.epochMilliseconds

/** The pull request for a branch among its candidates: the newest open one, else the newest of any state; nothing among none. */
export const preferredBranchPullRequest = (candidates: ReadonlyArray<BranchPullRequest>): BranchPullRequest | null => {
  const [newestOpen] = candidates.filter(candidate => candidate.entry.state === 'open').toSorted(newestFirst)
  return newestOpen ?? candidates.toSorted(newestFirst)[0] ?? null
}

/**
 * Whether a branch's pull request was closed or merged before the thread was created (`threadCreatedAtMillis`, epoch
 * milliseconds): an old pull request on a reused branch name is not the thread's, and the sweep skips it.
 */
export const closedBeforeThreadStarted = (candidate: BranchPullRequest, threadCreatedAtMillis: number): boolean =>
  candidate.entry.state !== 'open' && candidate.closedAt !== null && candidate.closedAt.epochMilliseconds < threadCreatedAtMillis
