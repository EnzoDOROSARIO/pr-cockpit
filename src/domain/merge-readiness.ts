import { Schema } from 'effect'
import { repositoryKey } from './forge-repository.ts'
import type { PullRequestListEntry } from './pull-request.ts'

/**
 * How close a pull request is to merging, as a tier from 1 (merge it now) to 5 (blocked by a conflict):
 * 1. open, checks passing and approved; 2. open, checks passing; 3. a draft, or any other open pull request;
 * 4. closed or merged; 5. open but conflicting with its base. A closed pull request is tier 4 even when its branch
 * conflicts: the conflict only matters while it can still be merged.
 */
export const mergeReadinessTier = (entry: PullRequestListEntry): 1 | 2 | 3 | 4 | 5 => {
  if (entry.state !== 'open') {
    return 4
  }
  if (entry.mergeability === 'conflicting') {
    return 5
  }
  if (entry.isDraft || entry.checksState !== 'passing') {
    return 3
  }
  return entry.reviewDecision === 'approved' ? 1 : 2
}

/** The orders the PR list offers: merge readiness (the default), most recently updated, newest opened. */
export const PullRequestSort = Schema.Literals(['merge-readiness', 'recently-updated', 'newest'])
export type PullRequestSort = typeof PullRequestSort.Type

type PullRequestComparator = (left: PullRequestListEntry, right: PullRequestListEntry) => number

const byRecentlyUpdated: PullRequestComparator = (left, right) => right.updatedAt.epochMilliseconds - left.updatedAt.epochMilliseconds

const byNewest: PullRequestComparator = (left, right) => right.createdAt.epochMilliseconds - left.createdAt.epochMilliseconds

const byMergeReadiness: PullRequestComparator = (left, right) => mergeReadinessTier(left) - mergeReadinessTier(right) || byRecentlyUpdated(left, right)

/** The last tie-break: repository, then number, so equal keys never leave the order to the input's. */
const byRepositoryThenNumber: PullRequestComparator = (left, right) =>
  repositoryKey(left.repository).localeCompare(repositoryKey(right.repository)) || left.number - right.number

const pullRequestComparators: Readonly<Record<PullRequestSort, PullRequestComparator>> = {
  'merge-readiness': byMergeReadiness,
  'recently-updated': byRecentlyUpdated,
  newest: byNewest,
}

/** Sorts pull requests in one of the list's orders, into a new array. */
export const sortPullRequests = (entries: ReadonlyArray<PullRequestListEntry>, sort: PullRequestSort): ReadonlyArray<PullRequestListEntry> => {
  const compare = pullRequestComparators[sort]
  return entries.toSorted((left, right) => compare(left, right) || byRepositoryThenNumber(left, right))
}
