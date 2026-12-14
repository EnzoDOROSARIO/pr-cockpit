import { Option, Schema } from 'effect'
import { PULL_REQUESTS_PANEL_PARAMS } from '../../contracts/pr-cockpit-panels.ts'
import type { PullRequestsPanelParam } from '../../contracts/pr-cockpit-panels.ts'
import { PullRequestSort } from '../../domain/merge-readiness.ts'
import {
  ChecksFilter,
  defaultPullRequestFilters,
  DraftFilter,
  InvolvementFilter,
  PullRequestStateFilter,
  ReviewFilter,
} from '../../domain/pull-request-filters.ts'

const pullRequestListParamFields = {
  state: PullRequestStateFilter,
  involvement: InvolvementFilter,
  project: Schema.String,
  draft: DraftFilter,
  review: ReviewFilter,
  checks: ChecksFilter,
  sort: PullRequestSort,
  search: Schema.String,
} satisfies Readonly<Record<PullRequestsPanelParam, Schema.Top>>

export const PullRequestListParams = Schema.Struct(pullRequestListParamFields)
export type PullRequestListParams = typeof PullRequestListParams.Type

export const defaultPullRequestListParams: PullRequestListParams = {
  state: defaultPullRequestFilters.state,
  involvement: defaultPullRequestFilters.involvement,
  project: '',
  draft: defaultPullRequestFilters.draft,
  review: defaultPullRequestFilters.review,
  checks: defaultPullRequestFilters.checks,
  sort: 'merge-readiness',
  search: '',
}

const readStateParam = Schema.decodeUnknownOption(PullRequestStateFilter)
const readInvolvementParam = Schema.decodeUnknownOption(InvolvementFilter)
const readDraftParam = Schema.decodeUnknownOption(DraftFilter)
const readReviewParam = Schema.decodeUnknownOption(ReviewFilter)
const readChecksParam = Schema.decodeUnknownOption(ChecksFilter)
const readSortParam = Schema.decodeUnknownOption(PullRequestSort)

export const readPullRequestListParams = (text: Readonly<Record<string, string>>): PullRequestListParams => ({
  state: Option.getOrElse(readStateParam(text['state']), () => defaultPullRequestListParams.state),
  involvement: Option.getOrElse(readInvolvementParam(text['involvement']), () => defaultPullRequestListParams.involvement),
  project: text['project'] ?? defaultPullRequestListParams.project,
  draft: Option.getOrElse(readDraftParam(text['draft']), () => defaultPullRequestListParams.draft),
  review: Option.getOrElse(readReviewParam(text['review']), () => defaultPullRequestListParams.review),
  checks: Option.getOrElse(readChecksParam(text['checks']), () => defaultPullRequestListParams.checks),
  sort: Option.getOrElse(readSortParam(text['sort']), () => defaultPullRequestListParams.sort),
  search: text['search'] ?? defaultPullRequestListParams.search,
})

export const writePullRequestListParams = (params: PullRequestListParams): Readonly<Record<string, string>> => ({
  state: params.state,
  involvement: params.involvement,
  project: params.project,
  draft: params.draft,
  review: params.review,
  checks: params.checks,
  sort: params.sort,
  search: params.search,
})

export const samePullRequestListParams = (left: PullRequestListParams, right: PullRequestListParams): boolean =>
  PULL_REQUESTS_PANEL_PARAMS.every(name => left[name] === right[name])

export const ListPullRequestsArgs = Schema.Struct({
  state: PullRequestStateFilter,
  involvement: InvolvementFilter,
  project: Schema.optionalKey(Schema.String),
  draft: DraftFilter,
  review: ReviewFilter,
  checks: ChecksFilter,
  search: Schema.String,
})
export type ListPullRequestsArgs = typeof ListPullRequestsArgs.Type

export const pullRequestListArgsOf = (params: PullRequestListParams): ListPullRequestsArgs => {
  const args = {
    state: params.state,
    involvement: params.involvement,
    draft: params.draft,
    review: params.review,
    checks: params.checks,
    search: params.search.trim(),
  }
  return params.project === '' ? args : { ...args, project: params.project }
}

export const pullRequestListArgsKey = (args: ListPullRequestsArgs): string =>
  JSON.stringify([args.state, args.involvement, args.project ?? '', args.draft, args.review, args.checks, args.search])

export const hasNonDefaultFilters = (params: PullRequestListParams): boolean =>
  params.state !== defaultPullRequestListParams.state ||
  params.involvement !== defaultPullRequestListParams.involvement ||
  params.project !== defaultPullRequestListParams.project ||
  params.draft !== defaultPullRequestListParams.draft ||
  params.review !== defaultPullRequestListParams.review ||
  params.checks !== defaultPullRequestListParams.checks
