import { repositorySlug } from '../../domain/forge-repository.ts'
import type { RepositoryRef } from '../../domain/forge-repository.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'

/** GitHub refuses longer search strings. */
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

const filterQualifiers = (filters: PullRequestFilters, viewerLogin: string): ReadonlyArray<string> => [
  'is:pr',
  ...stateQualifiers[filters.state],
  ...(filters.involvement === 'authored' ? [`author:${viewerLogin}`] : filters.involvement === 'reviewing' ? [`review-requested:${viewerLogin}`] : []),
  ...draftQualifiers[filters.draft],
  ...reviewQualifiers[filters.review],
  ...checksQualifiers[filters.checks],
]

export const gitHubSearchQueryFor = (repositories: ReadonlyArray<RepositoryRef>, filters: PullRequestFilters, viewerLogin: string): string =>
  [...filterQualifiers(filters, viewerLogin), ...repositories.map(repository => `repo:${repositorySlug(repository)}`), 'sort:updated-desc'].join(' ')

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
