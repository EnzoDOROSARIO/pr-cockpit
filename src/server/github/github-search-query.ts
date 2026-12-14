import { repositorySlug } from '../../domain/forge-repository.ts'
import type { RepositoryRef } from '../../domain/forge-repository.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'

/**
 * GitHub's search syntax for the PR list (`is:pr is:open author:ada repo:o/r sort:updated-desc`). Only the filters whose
 * GitHub qualifier means exactly what the domain filter means are pushed down; the server applies every filter again
 * afterwards, so a filter left out here (free text, `review: none`, `checks: none`) is still applied.
 */

/** GitHub refuses longer search strings, and many `repo:` qualifiers fill one fast: repositories are split to fit. */
const GITHUB_SEARCH_QUERY_LENGTH_LIMIT = 256

const stateQualifiers = {
  open: ['is:open'],
  // GitHub's `is:closed` includes merged pull requests; the domain's `closed` does not.
  closed: ['is:closed', 'is:unmerged'],
  merged: ['is:merged'],
  all: [],
} as const satisfies Record<PullRequestFilters['state'], ReadonlyArray<string>>

const draftQualifiers = { any: [], only: ['draft:true'], hide: ['draft:false'] } as const satisfies Record<PullRequestFilters['draft'], ReadonlyArray<string>>

// `review:none` means "no review yet", not the domain's "no review decision": left to the server.
const reviewQualifiers = {
  any: [],
  approved: ['review:approved'],
  'changes-requested': ['review:changes_requested'],
  'review-required': [],
  none: [],
} as const satisfies Record<PullRequestFilters['review'], ReadonlyArray<string>>

const checksQualifiers = {
  any: [],
  passing: ['status:success'],
  failing: ['status:failure'],
  pending: ['status:pending'],
  none: [],
} as const satisfies Record<PullRequestFilters['checks'], ReadonlyArray<string>>

/** The qualifiers before the repositories: kind, state, involvement, draft, review, checks. */
const filterQualifiers = (filters: PullRequestFilters, viewerLogin: string): ReadonlyArray<string> => [
  'is:pr',
  ...stateQualifiers[filters.state],
  ...(filters.involvement === 'authored' ? [`author:${viewerLogin}`] : filters.involvement === 'reviewing' ? [`review-requested:${viewerLogin}`] : []),
  ...draftQualifiers[filters.draft],
  ...reviewQualifiers[filters.review],
  ...checksQualifiers[filters.checks],
]

/** The search string for some repositories, most recently updated first. */
export const gitHubSearchQueryFor = (repositories: ReadonlyArray<RepositoryRef>, filters: PullRequestFilters, viewerLogin: string): string =>
  [...filterQualifiers(filters, viewerLogin), ...repositories.map(repository => `repo:${repositorySlug(repository)}`), 'sort:updated-desc'].join(' ')

/**
 * Splits repositories into groups whose search string stays within GitHub's length limit, in order. A repository whose
 * name alone overflows still gets a group of its own.
 */
export const batchRepositoriesForGitHubSearch = (
  repositories: ReadonlyArray<RepositoryRef>,
  filters: PullRequestFilters,
  viewerLogin: string,
): ReadonlyArray<ReadonlyArray<RepositoryRef>> =>
  repositories.reduce<Array<Array<RepositoryRef>>>((batches, repository) => {
    const current = batches.at(-1)
    if (current !== undefined && gitHubSearchQueryFor([...current, repository], filters, viewerLogin).length <= GITHUB_SEARCH_QUERY_LENGTH_LIMIT) {
      current.push(repository)
    } else {
      batches.push([repository])
    }
    return batches
  }, [])
