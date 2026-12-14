import type { PullRequestListEntry, ViewerInvolvement } from './pull-request.ts'

/** One section of the grouped PR list. */
export interface InvolvementGroup {
  readonly involvement: ViewerInvolvement
  /** The section heading: `Authored`, `Review requested` or `Others`. */
  readonly title: string
  readonly entries: ReadonlyArray<PullRequestListEntry>
}

const involvementGroupOrder: ReadonlyArray<{ readonly involvement: ViewerInvolvement; readonly title: string }> = [
  { involvement: 'authored', title: 'Authored' },
  { involvement: 'review-requested', title: 'Review requested' },
  { involvement: 'other', title: 'Others' },
]

/**
 * Groups pull requests by the viewer's involvement: Authored, then Review requested, then Others. Each group keeps the
 * order it was given (sort first), and a group with no pull request is left out.
 */
export const groupPullRequestsByInvolvement = (entries: ReadonlyArray<PullRequestListEntry>): ReadonlyArray<InvolvementGroup> =>
  involvementGroupOrder.flatMap(({ involvement, title }) => {
    const grouped = entries.filter(entry => entry.involvement === involvement)
    return grouped.length === 0 ? [] : [{ involvement, title, entries: grouped }]
  })
