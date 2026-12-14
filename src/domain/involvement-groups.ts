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

export const groupPullRequestsByInvolvement = (entries: ReadonlyArray<PullRequestListEntry>): ReadonlyArray<InvolvementGroup> =>
  involvementGroupOrder.flatMap(({ involvement, title }) => {
    const grouped = entries.filter(entry => entry.involvement === involvement)
    return grouped.length === 0 ? [] : [{ involvement, title, entries: grouped }]
  })
