import { pullRequestTargetKey, pullRequestTargetOf } from './pull-request-target.ts'
import type { PullRequestListEntry, ViewerInvolvement } from './pull-request.ts'

export interface InvolvementGroup {
  readonly involvement: ViewerInvolvement
  readonly title: string
  readonly entries: ReadonlyArray<PullRequestListEntry>
}

const involvementGroupOrder: ReadonlyArray<{ readonly involvement: ViewerInvolvement; readonly title: string }> = [
  { involvement: 'authored', title: 'Authored' },
  { involvement: 'review-requested', title: 'Review requested' },
  { involvement: 'other', title: 'Others' },
]

/** Where an involvement stands among the groups: 0 is the closest to the viewer. */
export const involvementRank = (involvement: ViewerInvolvement): number => involvementGroupOrder.findIndex(group => group.involvement === involvement)

/** Each pull request once, where it first came, as the copy that says the most specific involvement: only some reads can tell it. */
export const mergePullRequestReads = (entries: ReadonlyArray<PullRequestListEntry>): ReadonlyArray<PullRequestListEntry> => {
  const merged = new Map<string, PullRequestListEntry>()
  for (const entry of entries) {
    const key = pullRequestTargetKey(pullRequestTargetOf(entry))
    const held = merged.get(key)
    if (held === undefined || involvementRank(entry.involvement) < involvementRank(held.involvement)) {
      merged.set(key, entry)
    }
  }
  return [...merged.values()]
}

export const groupPullRequestsByInvolvement = (entries: ReadonlyArray<PullRequestListEntry>): ReadonlyArray<InvolvementGroup> =>
  involvementGroupOrder.flatMap(({ involvement, title }) => {
    const grouped = entries.filter(entry => entry.involvement === involvement)
    return grouped.length === 0 ? [] : [{ involvement, title, entries: grouped }]
  })
