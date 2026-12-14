import { describe, expect, it } from '@effect/vitest'
import { makePullRequestListEntry } from '../testing/pull-request-fixtures.ts'
import { groupPullRequestsByInvolvement } from './involvement-groups.ts'

describe('groupPullRequestsByInvolvement', () => {
  it('splits pull requests into Authored, Review requested and Others, keeping their order within each group', () => {
    const mine = makePullRequestListEntry({ number: 1, involvement: 'authored' })
    const asked = makePullRequestListEntry({ number: 2, involvement: 'review-requested' })
    const other = makePullRequestListEntry({ number: 3, involvement: 'other' })
    const alsoMine = makePullRequestListEntry({ number: 4, involvement: 'authored' })

    const groups = groupPullRequestsByInvolvement([mine, other, asked, alsoMine])

    expect(groups.map(group => [group.title, group.entries.map(entry => entry.number)])).toEqual([
      ['Authored', [1, 4]],
      ['Review requested', [2]],
      ['Others', [3]],
    ])
  })

  it('leaves out groups with no pull request', () => {
    const groups = groupPullRequestsByInvolvement([makePullRequestListEntry({ involvement: 'review-requested' })])

    expect(groups.map(group => group.involvement)).toEqual(['review-requested'])
  })
})
