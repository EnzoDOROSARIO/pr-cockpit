import { describe, expect, it } from '@effect/vitest'
import { makePullRequestListEntry } from '../testing/pull-request-fixtures.ts'
import { mergeReadinessTier, sortPullRequests } from './merge-readiness.ts'

const numbers = (entries: ReadonlyArray<{ readonly number: number }>) => entries.map(entry => entry.number)

describe('mergeReadinessTier', () => {
  it('puts open pull requests with passing checks and an approval first', () => {
    expect(mergeReadinessTier(makePullRequestListEntry({ checksState: 'passing', reviewDecision: 'approved' }))).toBe(1)
  })

  it('puts open pull requests with passing checks but no approval second', () => {
    expect(mergeReadinessTier(makePullRequestListEntry({ checksState: 'passing', reviewDecision: 'review-required' }))).toBe(2)
  })

  it('puts drafts and every other open pull request third', () => {
    expect(mergeReadinessTier(makePullRequestListEntry({ isDraft: true, checksState: 'passing', reviewDecision: 'approved' }))).toBe(3)
    expect(mergeReadinessTier(makePullRequestListEntry({ checksState: 'failing', reviewDecision: 'approved' }))).toBe(3)
    expect(mergeReadinessTier(makePullRequestListEntry({ checksState: 'pending' }))).toBe(3)
  })

  it('puts closed and merged pull requests fourth', () => {
    expect(mergeReadinessTier(makePullRequestListEntry({ state: 'merged', checksState: 'passing', reviewDecision: 'approved' }))).toBe(4)
    expect(mergeReadinessTier(makePullRequestListEntry({ state: 'closed', mergeability: 'conflicting' }))).toBe(4)
  })

  it('puts open pull requests that conflict with their base last, approved or not', () => {
    expect(mergeReadinessTier(makePullRequestListEntry({ mergeability: 'conflicting', checksState: 'passing', reviewDecision: 'approved' }))).toBe(5)
  })
})

describe('sortPullRequests', () => {
  const ready = makePullRequestListEntry({ number: 1, checksState: 'passing', reviewDecision: 'approved', updatedAt: '2026-12-01T10:00:00Z' })
  const passing = makePullRequestListEntry({ number: 2, checksState: 'passing', updatedAt: '2026-12-05T10:00:00Z' })
  const draft = makePullRequestListEntry({ number: 3, isDraft: true, updatedAt: '2026-12-02T10:00:00Z' })
  const merged = makePullRequestListEntry({ number: 4, state: 'merged', createdAt: '2026-12-03T10:00:00Z', updatedAt: '2026-12-06T10:00:00Z' })
  const conflicting = makePullRequestListEntry({ number: 5, mergeability: 'conflicting', updatedAt: '2026-12-07T10:00:00Z' })
  const otherOpen = makePullRequestListEntry({ number: 6, checksState: 'failing', createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-12-04T10:00:00Z' })

  it('orders by merge readiness by default, the most recently updated first within a tier', () => {
    expect(numbers(sortPullRequests([conflicting, merged, draft, otherOpen, passing, ready], 'merge-readiness'))).toEqual([1, 2, 6, 3, 4, 5])
  })

  it('orders by most recently updated', () => {
    expect(numbers(sortPullRequests([ready, passing, draft, merged, conflicting, otherOpen], 'recently-updated'))).toEqual([5, 4, 2, 6, 3, 1])
  })

  it('orders by newest first, by when each was opened', () => {
    expect(numbers(sortPullRequests([otherOpen, ready, merged], 'newest'))).toEqual([4, 1, 6])
  })

  it('breaks ties by repository then number, so the order never depends on the input order', () => {
    const at = '2026-12-01T10:00:00Z'
    const first = makePullRequestListEntry({ number: 7, updatedAt: at })
    const second = makePullRequestListEntry({ number: 8, updatedAt: at })
    expect(numbers(sortPullRequests([second, first], 'recently-updated'))).toEqual([7, 8])
  })

  it('leaves its input as it was', () => {
    const input = [merged, ready]
    sortPullRequests(input, 'merge-readiness')
    expect(numbers(input)).toEqual([4, 1])
  })
})
