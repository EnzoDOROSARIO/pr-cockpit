import { Option, Schema } from 'effect'
import { PULL_REQUESTS_PANEL_PARAMS } from '../../../plugin/contracts/pr-cockpit-panels.ts'
import type { PullRequestsPanelParam } from '../../../plugin/contracts/pr-cockpit-panels.ts'
import { PullRequestSort } from '../../../plugin/domain/merge-readiness.ts'
import {
  ChecksFilter,
  defaultPullRequestFilters,
  DraftFilter,
  InvolvementFilter,
  PullRequestStateFilter,
  ReviewFilter,
} from '../../../plugin/domain/pull-request-filters.ts'

// Keyed by the params the `PanelKind` declares (`PULL_REQUESTS_PANEL_PARAMS`): a param missing on either side fails here.
const pullRequestListParamFields = {
  state: PullRequestStateFilter,
  involvement: InvolvementFilter,
  /** Absolute path of one NOTREcode project, or `''` for every project. */
  project: Schema.String,
  draft: DraftFilter,
  review: ReviewFilter,
  checks: ChecksFilter,
  sort: PullRequestSort,
  /** The search box as typed: the list is asked for it trimmed. */
  search: Schema.String,
} satisfies Readonly<Record<PullRequestsPanelParam, Schema.Top>>

/**
 * The Pull requests panel's params: its filters, sort and search, as the layout keeps them with the panel
 * (`PanelKind.params`, written with `IslandEvents.ParamsChanged`) so a reload opens the list as it was left. The layout
 * hands them back as text (`IslandParams`), so each is written as a string and read back with its own fallback.
 */
export const PullRequestListParams = Schema.Struct(pullRequestListParamFields)
export type PullRequestListParams = typeof PullRequestListParams.Type

/** Open pull requests of anyone in every project, drafts included, in merge-readiness order, unsearched. */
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

/**
 * Reads the panel's params from the text the layout hands back. A param a stored layout lacks, or holds a value an
 * older or newer build wrote, falls back to its default alone, so one stale value never resets the others.
 */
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

/** The panel's params as `IslandEvents.ParamsChanged` sends them: every one, as text. */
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

/** Whether two sets of params show the same list: what decides that the layout's copy is out of date. */
export const samePullRequestListParams = (left: PullRequestListParams, right: PullRequestListParams): boolean =>
  PULL_REQUESTS_PANEL_PARAMS.every(name => left[name] === right[name])

/** What the list is read for: the filters and the trimmed search. Sorting is the view's, so it is left out. */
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

/** The list's args for the panel's params; `project` only when one is picked. */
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

/** One string per distinct set of args, in a fixed field order: what tells two reads of the list apart. */
export const pullRequestListArgsKey = (args: ListPullRequestsArgs): string =>
  JSON.stringify([args.state, args.involvement, args.project ?? '', args.draft, args.review, args.checks, args.search])

/** Whether any filter is set away from its default (the sort and the search aside): the "nothing under these filters" case. */
export const hasNonDefaultFilters = (params: PullRequestListParams): boolean =>
  params.state !== defaultPullRequestListParams.state ||
  params.involvement !== defaultPullRequestListParams.involvement ||
  params.project !== defaultPullRequestListParams.project ||
  params.draft !== defaultPullRequestListParams.draft ||
  params.review !== defaultPullRequestListParams.review ||
  params.checks !== defaultPullRequestListParams.checks
