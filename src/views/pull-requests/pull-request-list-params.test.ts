import { describe, expect, it } from '@effect/vitest'
import {
  defaultPullRequestListParams,
  hasNonDefaultFilters,
  pullRequestListArgsOf,
  readPullRequestListParams,
  writePullRequestListParams,
} from './pull-request-list-params.ts'

describe('pull request list panel params', () => {
  it('reads a panel opened with no params as open pull requests in merge-readiness order, unsearched', () => {
    expect(readPullRequestListParams({})).toEqual({
      state: 'open',
      involvement: 'all',
      project: '',
      draft: 'any',
      review: 'any',
      checks: 'any',
      sort: 'merge-readiness',
      search: '',
    })
  })

  it('reads every param the panel writes back unchanged', () => {
    const params = {
      state: 'merged',
      involvement: 'reviewing',
      project: '/work/octo-repo',
      draft: 'hide',
      review: 'changes-requested',
      checks: 'failing',
      sort: 'newest',
      search: 'login bug',
    } as const
    expect(readPullRequestListParams(writePullRequestListParams(params))).toEqual(params)
  })

  it('writes every param as text, as the layout hands them back through IslandParams', () => {
    expect(writePullRequestListParams(defaultPullRequestListParams)).toEqual({
      state: 'open',
      involvement: 'all',
      project: '',
      draft: 'any',
      review: 'any',
      checks: 'any',
      sort: 'merge-readiness',
      search: '',
    })
  })

  it('falls back to the default of each param a stored layout holds an unknown value for, keeping the others', () => {
    expect(readPullRequestListParams({ state: 'archived', sort: 'alphabetical', checks: 'passing' })).toEqual({
      ...defaultPullRequestListParams,
      checks: 'passing',
    })
  })

  it('asks the list for the filters and the trimmed search, and every project when none is picked', () => {
    expect(pullRequestListArgsOf({ ...defaultPullRequestListParams, search: '  login  ', sort: 'newest' })).toEqual({
      state: 'open',
      involvement: 'all',
      draft: 'any',
      review: 'any',
      checks: 'any',
      search: 'login',
    })
    expect(pullRequestListArgsOf({ ...defaultPullRequestListParams, project: '/work/octo-repo' })).toMatchObject({ project: '/work/octo-repo' })
  })

  it('tells filters set away from their defaults, whatever the sort and the search', () => {
    expect(hasNonDefaultFilters({ ...defaultPullRequestListParams, sort: 'newest', search: 'x' })).toBe(false)
    expect(hasNonDefaultFilters({ ...defaultPullRequestListParams, state: 'all' })).toBe(true)
    expect(hasNonDefaultFilters({ ...defaultPullRequestListParams, project: '/work/octo-repo' })).toBe(true)
  })
})
