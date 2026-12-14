import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { ProjectRef } from '../../../plugin/domain/forge-repository.ts'
import { PullRequestSort } from '../../../plugin/domain/merge-readiness.ts'
import { ChecksFilter, DraftFilter, InvolvementFilter, PullRequestStateFilter, ReviewFilter } from '../../../plugin/domain/pull-request-filters.ts'
import { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'
import { ProjectListUnreadable } from '../queries/list-projects.ts'
import { PullRequestListPage, PullRequestListUnreadable } from '../queries/list-pull-requests.ts'
import { ListPullRequestsArgs } from './pull-request-list-params.ts'

/**
 * What happens to the Pull requests panel (`PullRequestListPanel`), as facts its `update` decides about. Its own module
 * so the panel's view functions (pull-request-list-view.ts) and its Commands (pull-request-list-panel.ts) both build
 * them without importing each other.
 */
export const PullRequestListPanelMessage = UiSchema.TaggedEnum({
  /** The panel's params, as the layout handed them over (`IslandParams`). */
  CompletedReadPanelParams: { params: Schema.Record(Schema.String, Schema.String) },
  ClickedStateFilter: { state: PullRequestStateFilter },
  ClickedInvolvementFilter: { involvement: InvolvementFilter },
  ChangedProjectFilter: { project: Schema.String },
  ChangedDraftFilter: { draft: DraftFilter },
  ChangedReviewFilter: { review: ReviewFilter },
  ChangedChecksFilter: { checks: ChecksFilter },
  ChangedSort: { sort: PullRequestSort },
  UpdatedSearch: { search: Schema.String },
  /** Enter in the search box. */
  SubmittedSearch: {},
  ClickedClearSearch: {},
  ClickedResetFilters: {},
  ClickedRefresh: {},
  /** The Retry of the failed, sign-in or refresh-failed state. */
  ClickedRetry: {},
  SucceededRefreshPullRequestList: {},
  FailedRefreshPullRequestList: { message: Schema.String },
  ClickedLoadMore: {},
  /** A plain press on a row: the Pull request panel opens on it beside the list. */
  ClickedPullRequest: { pullRequest: PullRequestTarget },
  /** `prCockpit.pullRequests.refetchSignals` said the list should be read again. */
  SignalledRefetch: {},
  FocusedWindow: {},
  BlurredWindow: {},
  CompletedCheckPullRequestListAge: { stale: Schema.Boolean },
  CompletedRememberFocusForRemount: {},
  /** What the memo kept for the list's args (pull-request-list-memo.ts), and whether it is 10 seconds old. */
  CompletedRecallPullRequestList: {
    recalled: Schema.NullOr(Schema.Struct({ args: ListPullRequestsArgs, page: PullRequestListPage })),
    stale: Schema.Boolean,
  },
  /** The first page of the list for `args`. */
  SucceededReadPullRequestList: { args: ListPullRequestsArgs, page: PullRequestListPage },
  FailedReadPullRequestList: { args: ListPullRequestsArgs, failure: PullRequestListUnreadable },
  /** The next page of the list for `args` ("Load more"). */
  SucceededReadMorePullRequests: { args: ListPullRequestsArgs, page: PullRequestListPage },
  FailedReadMorePullRequests: { args: ListPullRequestsArgs, failure: PullRequestListUnreadable },
  SucceededReadProjects: { projects: Schema.Array(ProjectRef) },
  FailedReadProjects: { failure: ProjectListUnreadable },
  /** The list's 5-minute timer ticked while the page shows. */
  TickedListTimer: {},
  /** Where the panel is drawn, read as it mounts (locate-panel.ts): in a sidebar, or the main area. */
  CompletedLocatePanel: { inSidebar: Schema.Boolean },
})
export type PullRequestListPanelMessage = typeof PullRequestListPanelMessage.Type
