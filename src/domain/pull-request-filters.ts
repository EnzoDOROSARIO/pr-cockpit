import { Schema } from 'effect'
import { repositorySlug } from './forge-repository.ts'
import { ChecksState, ReviewDecision } from './pull-request.ts'
import type { PullRequestListEntry } from './pull-request.ts'

export const PullRequestStateFilter = Schema.Literals(['open', 'closed', 'merged', 'all'])
export type PullRequestStateFilter = typeof PullRequestStateFilter.Type

export const InvolvementFilter = Schema.Literals(['all', 'authored', 'reviewing'])
export type InvolvementFilter = typeof InvolvementFilter.Type

export const DraftFilter = Schema.Literals(['any', 'only', 'hide'])
export type DraftFilter = typeof DraftFilter.Type

export const ReviewFilter = Schema.Union([Schema.Literal('any'), ReviewDecision])
export type ReviewFilter = typeof ReviewFilter.Type

export const ChecksFilter = Schema.Union([Schema.Literal('any'), ChecksState])
export type ChecksFilter = typeof ChecksFilter.Type

export interface PullRequestFilters {
  readonly state: PullRequestStateFilter
  readonly involvement: InvolvementFilter
  readonly draft: DraftFilter
  readonly review: ReviewFilter
  readonly checks: ChecksFilter
  readonly search: string
}

export const defaultPullRequestFilters: PullRequestFilters = {
  state: 'open',
  involvement: 'all',
  draft: 'any',
  review: 'any',
  checks: 'any',
  search: '',
}

const searchableTextOf = (entry: PullRequestListEntry): ReadonlyArray<string> =>
  [
    entry.title,
    `#${entry.number}`,
    entry.author?.login ?? '',
    entry.headBranch,
    entry.baseBranch,
    repositorySlug(entry.repository),
    ...entry.labels.map(label => label.name),
  ].map(text => text.toLowerCase())

const matchesSearch = (entry: PullRequestListEntry, search: string): boolean => {
  const words = search
    .toLowerCase()
    .split(/\s+/u)
    .filter(word => word !== '')
  const texts = searchableTextOf(entry)
  return words.every(word => texts.some(text => text.includes(word)))
}

const matchesInvolvement = (entry: PullRequestListEntry, involvement: InvolvementFilter): boolean => {
  switch (involvement) {
    case 'all':
      return true
    case 'authored':
      return entry.involvement === 'authored'
    case 'reviewing':
      return entry.involvement === 'review-requested'
  }
}

const matchesDraft = (entry: PullRequestListEntry, draft: DraftFilter): boolean => {
  switch (draft) {
    case 'any':
      return true
    case 'only':
      return entry.isDraft
    case 'hide':
      return !entry.isDraft
  }
}

export const matchesPullRequestFilters = (entry: PullRequestListEntry, filters: PullRequestFilters): boolean =>
  (filters.state === 'all' || entry.state === filters.state) &&
  matchesInvolvement(entry, filters.involvement) &&
  matchesDraft(entry, filters.draft) &&
  (filters.review === 'any' || entry.reviewDecision === filters.review) &&
  (filters.checks === 'any' || entry.checksState === filters.checks) &&
  matchesSearch(entry, filters.search)
