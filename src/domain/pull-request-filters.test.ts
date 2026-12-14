import { describe, expect, it } from '@effect/vitest'
import { makePullRequestListEntry, makeRepositoryRef } from '../testing/pull-request-fixtures.ts'
import { defaultPullRequestFilters, matchesPullRequestFilters } from './pull-request-filters.ts'
import type { PullRequestFilters } from './pull-request-filters.ts'

const matches = (overrides: Partial<PullRequestFilters>, entry = makePullRequestListEntry()) =>
  matchesPullRequestFilters(entry, { ...defaultPullRequestFilters, ...overrides })

describe('matchesPullRequestFilters', () => {
  it('shows open pull requests of anyone, drafts included, by default', () => {
    expect(matches({})).toBe(true)
    expect(matches({}, makePullRequestListEntry({ isDraft: true }))).toBe(true)
    expect(matches({}, makePullRequestListEntry({ state: 'merged' }))).toBe(false)
  })

  it('filters by state, all meaning every state', () => {
    const merged = makePullRequestListEntry({ state: 'merged' })
    expect(matches({ state: 'merged' }, merged)).toBe(true)
    expect(matches({ state: 'closed' }, merged)).toBe(false)
    expect(matches({ state: 'all' }, merged)).toBe(true)
  })

  it('filters by the viewer’s involvement: authored, or reviewing for a requested review', () => {
    const asked = makePullRequestListEntry({ involvement: 'review-requested' })
    expect(matches({ involvement: 'reviewing' }, asked)).toBe(true)
    expect(matches({ involvement: 'authored' }, asked)).toBe(false)
    expect(matches({ involvement: 'authored' }, makePullRequestListEntry({ involvement: 'authored' }))).toBe(true)
  })

  it('shows only drafts, or hides them', () => {
    const draft = makePullRequestListEntry({ isDraft: true })
    expect(matches({ draft: 'only' }, draft)).toBe(true)
    expect(matches({ draft: 'only' })).toBe(false)
    expect(matches({ draft: 'hide' }, draft)).toBe(false)
  })

  it('filters by review decision and by checks state', () => {
    const approvedGreen = makePullRequestListEntry({ reviewDecision: 'approved', checksState: 'passing' })
    expect(matches({ review: 'approved', checks: 'passing' }, approvedGreen)).toBe(true)
    expect(matches({ review: 'changes-requested' }, approvedGreen)).toBe(false)
    expect(matches({ checks: 'failing' }, approvedGreen)).toBe(false)
  })

  it('searches every word, case-insensitively, in the title, number, author, branches, labels and repository', () => {
    const entry = makePullRequestListEntry({
      number: 42,
      title: 'Fix the login redirect',
      author: { login: 'Ada', avatarUrl: '' },
      headBranch: 'fix/login',
      labels: [{ name: 'Security', color: 'd73a4a' }],
      repository: makeRepositoryRef({ owner: 'acme', name: 'portal' }),
    })
    expect(matches({ search: 'LOGIN redirect' }, entry)).toBe(true)
    expect(matches({ search: '#42' }, entry)).toBe(true)
    expect(matches({ search: 'ada security' }, entry)).toBe(true)
    expect(matches({ search: 'acme/portal fix/login' }, entry)).toBe(true)
    expect(matches({ search: 'login logout' }, entry)).toBe(false)
    expect(matches({ search: '   ' }, entry)).toBe(true)
  })
})
