import { Schema } from 'effect'
import { repositorySlug } from './forge-repository.ts'
import { ChecksState, ReviewDecision } from './pull-request.ts'
import type { PullRequestListEntry } from './pull-request.ts'

/** Which states the list shows: one state, or `all`. */
export const PullRequestStateFilter = Schema.Literals(['open', 'closed', 'merged', 'all'])
export type PullRequestStateFilter = typeof PullRequestStateFilter.Type

/** Whose pull requests the list shows: everyone's, the viewer's own, or those awaiting the viewer's review. */
export const InvolvementFilter = Schema.Literals(['all', 'authored', 'reviewing'])
export type InvolvementFilter = typeof InvolvementFilter.Type

/** Drafts: shown with the rest (`any`), shown alone (`only`), or hidden (`hide`). */
export const DraftFilter = Schema.Literals(['any', 'only', 'hide'])
export type DraftFilter = typeof DraftFilter.Type

/** One review decision, or `any`. */
export const ReviewFilter = Schema.Union([Schema.Literal('any'), ReviewDecision])
export type ReviewFilter = typeof ReviewFilter.Type

/** One checks state, or `any`. */
export const ChecksFilter = Schema.Union([Schema.Literal('any'), ChecksState])
export type ChecksFilter = typeof ChecksFilter.Type

/** Every filter of the PR list, with a value each (`defaultPullRequestFilters` fills what a caller leaves out). */
export interface PullRequestFilters {
  readonly state: PullRequestStateFilter
  readonly involvement: InvolvementFilter
  readonly draft: DraftFilter
  readonly review: ReviewFilter
  readonly checks: ChecksFilter
  /** Free text: every word must appear in the title, `#number`, author, branches, labels or `owner/name`. */
  readonly search: string
}

/** Open pull requests, anyone's, drafts included, any review or checks, no search. */
export const defaultPullRequestFilters: PullRequestFilters = {
  state: 'open',
  involvement: 'all',
  draft: 'any',
  review: 'any',
  checks: 'any',
  search: '',
}

/** What a search word is matched against, lower-cased. */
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

/**
 * Whether a pull request passes every filter. The server applies it to what a forge returns, whatever the forge could
 * already filter, so every forge answers the same filters the same way.
 */
export const matchesPullRequestFilters = (entry: PullRequestListEntry, filters: PullRequestFilters): boolean =>
  (filters.state === 'all' || entry.state === filters.state) &&
  matchesInvolvement(entry, filters.involvement) &&
  matchesDraft(entry, filters.draft) &&
  (filters.review === 'any' || entry.reviewDecision === filters.review) &&
  (filters.checks === 'any' || entry.checksState === filters.checks) &&
  matchesSearch(entry, filters.search)
