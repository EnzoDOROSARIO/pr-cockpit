import { Schema } from 'effect'
import { repositoryKey } from './forge-repository.ts'
import type { PullRequestListEntry } from './pull-request.ts'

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

export const PullRequestSort = Schema.Literals(['merge-readiness', 'recently-updated', 'newest'])
export type PullRequestSort = typeof PullRequestSort.Type

type PullRequestComparator = (left: PullRequestListEntry, right: PullRequestListEntry) => number

const byRecentlyUpdated: PullRequestComparator = (left, right) => right.updatedAt.epochMilliseconds - left.updatedAt.epochMilliseconds

const byNewest: PullRequestComparator = (left, right) => right.createdAt.epochMilliseconds - left.createdAt.epochMilliseconds

const byMergeReadiness: PullRequestComparator = (left, right) => mergeReadinessTier(left) - mergeReadinessTier(right) || byRecentlyUpdated(left, right)

const byRepositoryThenNumber: PullRequestComparator = (left, right) =>
  repositoryKey(left.repository).localeCompare(repositoryKey(right.repository)) || left.number - right.number

const pullRequestComparators: Readonly<Record<PullRequestSort, PullRequestComparator>> = {
  'merge-readiness': byMergeReadiness,
  'recently-updated': byRecentlyUpdated,
  newest: byNewest,
}

export const sortPullRequests = (entries: ReadonlyArray<PullRequestListEntry>, sort: PullRequestSort): ReadonlyArray<PullRequestListEntry> => {
  const compare = pullRequestComparators[sort]
  return entries.toSorted((left, right) => compare(left, right) || byRepositoryThenNumber(left, right))
}
