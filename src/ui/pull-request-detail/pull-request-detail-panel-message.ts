import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { PullRequestActionOutput } from '../../../plugin/contracts/pull-request-action-contract.ts'
import { PullRequestLinkedThreadsOutput } from '../../../plugin/contracts/pull-request-linked-threads-contract.ts'
import { RefetchReason } from '../../../plugin/contracts/pull-request-refresh-contracts.ts'
import { MergeMethod } from '../../../plugin/domain/forge-capabilities.ts'
import { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'
import { PullRequestChecksPage, PullRequestChecksUnreadable } from '../queries/get-pull-request-checks.ts'
import { PullRequestDetailPage, PullRequestDetailUnreadable } from '../queries/get-pull-request-detail.ts'
import { PullRequestLinkedThreadsUnreadable } from '../queries/list-pull-request-linked-threads.ts'

/**
 * What happens to the Pull request panel (`PullRequestDetailPanel`), as facts its `update` decides about. Its own module
 * so the panel's view functions (pull-request-detail-view.ts) and its Commands (pull-request-detail-panel.ts) both build
 * them without importing each other.
 */
export const PullRequestDetailPanelMessage = UiSchema.TaggedEnum({
  /** The panel's params, as the layout handed them over (`IslandParams`). */
  CompletedReadPullRequestPanelParams: { params: Schema.Record(Schema.String, Schema.String) },
  SucceededReadPullRequestDetail: { page: PullRequestDetailPage },
  FailedReadPullRequestDetail: { failure: PullRequestDetailUnreadable },
  SucceededReadPullRequestChecks: { page: PullRequestChecksPage },
  FailedReadPullRequestChecks: { failure: PullRequestChecksUnreadable },
  SucceededReadPullRequestLinkedThreads: { output: PullRequestLinkedThreadsOutput },
  FailedReadPullRequestLinkedThreads: { failure: PullRequestLinkedThreadsUnreadable },
  /** The detail's 10-minute timer ticked while the page shows. */
  TickedDetailTimer: {},
  /** The checks' timer (45 or 60 seconds) ticked while the page shows. */
  TickedChecksTimer: {},
  ClickedRefresh: {},
  /** The Retry of the failed, not-found, sign-in or refresh-failed state. */
  ClickedRetry: {},
  SucceededRefreshPullRequest: {},
  FailedRefreshPullRequest: { message: Schema.String },
  ClickedCopyLink: { url: Schema.String },
  SucceededCopyPullRequestLink: {},
  FailedCopyPullRequestLink: { message: Schema.String },
  /** `prCockpit.pullRequests.refetchSignals` said views should read again; `pullRequest` names the one it is about. */
  SignalledRefetch: { reason: RefetchReason, pullRequest: Schema.NullOr(PullRequestTarget) },
  FocusedWindow: {},
  CompletedCheckPullRequestDetailAge: { stale: Schema.Boolean },
  ClickedReadyForReview: {},
  /** Merge: opens the merge dialog on the head commit shown now. */
  ClickedMerge: {},
  /** The merge dialog asked to close: Cancel, its close button, Escape, a press outside. */
  RequestedCloseMergeDialog: {},
  SelectedMergeMethod: { method: MergeMethod },
  /** The merge dialog's Merge (or Enter). */
  SubmittedMergeForm: {},
  SucceededRunPullRequestAction: { output: PullRequestActionOutput },
  /** The action could not be asked for (the connection, a refusal by the page). */
  FailedRunPullRequestAction: { message: Schema.String },
  /** The Retry of a failed action: sends the same action again (a merge with the same method and head). */
  ClickedRetryPullRequestAction: {},
  /** Review new commits, after a merge refused because the head moved: reads the pull request again. */
  ClickedReviewNewCommits: {},
  /** Fix checks: puts a prompt listing the failing checks in the linked thread's message box. */
  ClickedFixChecks: {},
  /** Resolve conflicts: puts a prompt about the conflicts in the linked thread's message box. */
  ClickedResolveConflicts: {},
})
export type PullRequestDetailPanelMessage = typeof PullRequestDetailPanelMessage.Type
