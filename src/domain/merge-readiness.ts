import { Schema } from 'effect'
import { repositoryKey } from './forge-repository.ts'
import type { PullRequestListEntry, ViewerInvolvement } from './pull-request.ts'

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

/** What an author has to act on first in their own pull requests: 1 is the most urgent. */
export const authoredUrgencyTier = (entry: PullRequestListEntry): 1 | 2 | 3 | 4 | 5 | 6 | 7 => {
  if (entry.state !== 'open') {
    return 7
  }
  if (entry.mergeability === 'conflicting') {
    return 1
  }
  if (entry.reviewDecision === 'changes-requested') {
    return 2
  }
  if (entry.checksState === 'failing') {
    return 3
  }
  if (entry.isDraft) {
    return 4
  }
  return entry.checksState === 'passing' && entry.reviewDecision === 'approved' ? 6 : 5
}

export const PullRequestSort = Schema.Literals(['merge-readiness', 'blocked-on-me', 'recently-updated', 'newest', 'oldest', 'largest', 'smallest'])
export type PullRequestSort = typeof PullRequestSort.Type

type PullRequestComparator = (left: PullRequestListEntry, right: PullRequestListEntry) => number

const byRecentlyUpdated: PullRequestComparator = (left, right) => right.updatedAt.epochMilliseconds - left.updatedAt.epochMilliseconds

const byOldest: PullRequestComparator = (left, right) => left.createdAt.epochMilliseconds - right.createdAt.epochMilliseconds

const changedLinesOf = (entry: PullRequestListEntry): number | null =>
  entry.changeSize === null ? null : entry.changeSize.additions + entry.changeSize.deletions

/** An unknown size comes last whichever way the known ones go. */
const byChangedLines =
  (direction: 1 | -1): PullRequestComparator =>
  (left, right) => {
    const leftLines = changedLinesOf(left)
    const rightLines = changedLinesOf(right)
    if (leftLines === null || rightLines === null) {
      return Number(leftLines === null) - Number(rightLines === null)
    }
    return direction * (leftLines - rightLines)
  }

const bySmallest = byChangedLines(1)

const byLargest = byChangedLines(-1)

const byMergeReadiness: PullRequestComparator = (left, right) => mergeReadinessTier(left) - mergeReadinessTier(right) || bySmallest(left, right)

const involvementRanks: Readonly<Record<ViewerInvolvement, number>> = { authored: 1, 'review-requested': 2, other: 3 }

const blockedOnMeTier = (entry: PullRequestListEntry): number => {
  switch (entry.involvement) {
    case 'authored':
      return authoredUrgencyTier(entry)
    case 'review-requested':
      return entry.state === 'open' ? 1 : 2
    case 'other':
      return 1
  }
}

/** Involvement first, so that sorting the whole list and sorting inside each involvement group give the same order. */
const byBlockedOnMe: PullRequestComparator = (left, right) =>
  involvementRanks[left.involvement] - involvementRanks[right.involvement] || blockedOnMeTier(left) - blockedOnMeTier(right)

const byRepositoryThenNumber: PullRequestComparator = (left, right) =>
  repositoryKey(left.repository).localeCompare(repositoryKey(right.repository)) || left.number - right.number

const pullRequestComparators: Readonly<Record<PullRequestSort, PullRequestComparator>> = {
  'merge-readiness': byMergeReadiness,
  'blocked-on-me': byBlockedOnMe,
  'recently-updated': byRecentlyUpdated,
  newest: (left, right) => byOldest(right, left),
  oldest: byOldest,
  largest: byLargest,
  smallest: bySmallest,
}

/** Whatever the sort, ties go to the most recently updated, then to the repository and number. */
export const sortPullRequests = (entries: ReadonlyArray<PullRequestListEntry>, sort: PullRequestSort): ReadonlyArray<PullRequestListEntry> => {
  const compare = pullRequestComparators[sort]
  return entries.toSorted((left, right) => compare(left, right) || byRecentlyUpdated(left, right) || byRepositoryThenNumber(left, right))
}
