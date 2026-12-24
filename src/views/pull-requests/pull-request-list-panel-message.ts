import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { ProjectRef } from '../../domain/forge-repository.ts'
import { PullRequestSort } from '../../domain/merge-readiness.ts'
import { AuthorFilter, ChecksFilter, DraftFilter, InvolvementFilter, PullRequestStateFilter, ReviewFilter } from '../../domain/pull-request-filters.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { FilterOptionsArgs, FoundFilterOptions } from '../queries/list-filter-options.ts'
import { ProjectListUnreadable } from '../queries/list-projects.ts'
import { PullRequestListPage, PullRequestListUnreadable } from '../queries/list-pull-requests.ts'
import { FilterPickerKind } from './filter-picker-state.ts'
import { ListPullRequestsArgs } from './pull-request-list-params.ts'

export const PullRequestListPanelMessage = UiSchema.TaggedEnum({
  CompletedReadPanelParams: { params: Schema.Record(Schema.String, Schema.String) },
  ClickedStateFilter: { state: PullRequestStateFilter },
  ClickedInvolvementFilter: { involvement: InvolvementFilter },
  ChangedDraftFilter: { draft: DraftFilter },
  ChangedReviewFilter: { review: ReviewFilter },
  ChangedChecksFilter: { checks: ChecksFilter },
  OpenedFilterPicker: { kind: FilterPickerKind },
  TypedFilterPickerSearch: { search: Schema.String },
  PickedAuthor: { author: AuthorFilter },
  ToggledLabel: { name: Schema.String },
  ToggledProject: { path: Schema.String },
  ClickedClearTicks: {},
  ClickedApplyTicks: {},
  ClosedFilterPicker: {},
  SucceededReadFilterOptions: { found: FoundFilterOptions },
  FailedReadFilterOptions: { args: FilterOptionsArgs, failure: PullRequestListUnreadable },
  ChangedSort: { sort: PullRequestSort },
  UpdatedSearch: { search: Schema.String },
  SubmittedSearch: {},
  ClickedClearSearch: {},
  ClickedResetFilters: {},
  ClickedShowEveryProject: {},
  ClickedRefresh: {},
  ClickedRetry: {},
  SucceededRefreshPullRequestList: {},
  FailedRefreshPullRequestList: { message: Schema.String },
  ClickedLoadMore: {},
  ClickedPullRequest: { pullRequest: PullRequestTarget },
  SignalledRefetch: {},
  FocusedWindow: {},
  BlurredWindow: {},
  CompletedCheckPullRequestListAge: { stale: Schema.Boolean },
  CompletedRememberFocusForRemount: {},
  CompletedRecallPullRequestList: {
    recalled: Schema.NullOr(Schema.Struct({ args: ListPullRequestsArgs, page: PullRequestListPage })),
    stale: Schema.Boolean,
  },
  SucceededReadPullRequestList: { args: ListPullRequestsArgs, page: PullRequestListPage },
  FailedReadPullRequestList: { args: ListPullRequestsArgs, failure: PullRequestListUnreadable },
  SucceededReadMorePullRequests: { args: ListPullRequestsArgs, page: PullRequestListPage },
  FailedReadMorePullRequests: { args: ListPullRequestsArgs, failure: PullRequestListUnreadable },
  SucceededReadProjects: { projects: Schema.Array(ProjectRef) },
  FailedReadProjects: { failure: ProjectListUnreadable },
  TickedListTimer: {},
  CompletedLocatePanel: { inSidebar: Schema.Boolean },
})
export type PullRequestListPanelMessage = typeof PullRequestListPanelMessage.Type
