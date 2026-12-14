import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { PullRequestActionOutput } from '../../../plugin/contracts/pull-request-action-contract.ts'
import { LinkThreadPullRequestOutput, UnlinkThreadPullRequestOutput } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import { MergeMethod } from '../../../plugin/domain/forge-capabilities.ts'
import { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'
import { ThreadPullRequestsPage, ThreadPullRequestsUnreadable } from '../queries/list-thread-pull-requests.ts'

/** A failing check as a Fix checks prompt lists it. */
const FailingCheck = Schema.Struct({ name: Schema.String, workflow: Schema.NullOr(Schema.String), detailsUrl: Schema.NullOr(Schema.String) })

/**
 * What happens to the Linked pull requests panel (`ThreadPullRequestsPanel`), as facts its `update` decides about. Its
 * own module so the panel's view functions (thread-pull-requests-view.ts) and its Commands (thread-pull-requests-panel.ts)
 * both build them without importing each other.
 */
export const ThreadPullRequestsPanelMessage = UiSchema.TaggedEnum({
  /** The panel's params, as the layout handed them over (`IslandParams`). */
  CompletedReadThreadPanelParams: { params: Schema.Record(Schema.String, Schema.String) },
  /** A plain press on a row: open its Pull request panel beside. */
  ClickedPullRequest: { pullRequest: PullRequestTarget },
  /** A row's actions toggle; `key` is the row's pull request key. */
  ToggledRowMenu: { key: Schema.String },
  /** Escape in an open row menu. */
  PressedEscapeInRowMenu: {},
  ClickedCopyLink: { key: Schema.String, url: Schema.String },
  SucceededCopyThreadPullRequestLink: { key: Schema.String },
  FailedCopyThreadPullRequestLink: { message: Schema.String },
  /** Unlink from thread (a link made by hand) or Dismiss from thread (a link found from the branch). */
  ClickedUnlink: { pullRequest: PullRequestTarget },
  SucceededUnlinkThreadPullRequest: { outcome: UnlinkThreadPullRequestOutput },
  FailedUnlinkThreadPullRequest: { message: Schema.String },
  /** The header's, or the empty state's, Link pull request. */
  ClickedLinkPullRequest: {},
  /** The link dialog asked to close: its close button, Escape, a press outside. */
  RequestedCloseLinkDialog: {},
  UpdatedLinkText: { text: Schema.String },
  /** The link form was submitted (Enter, or the dialog's Link button). */
  SubmittedLinkForm: {},
  SucceededLinkThreadPullRequest: { outcome: LinkThreadPullRequestOutput },
  FailedLinkThreadPullRequest: { message: Schema.String },
  /** The badge feed said this thread's links changed: read them again. */
  ChangedThreadPullRequests: {},
  SucceededReadThreadPullRequests: { page: ThreadPullRequestsPage },
  FailedReadThreadPullRequests: { failure: ThreadPullRequestsUnreadable },
  /** The links' 1-minute timer ticked while the page shows. */
  TickedLinksTimer: {},
  /** The Retry of the failed or sign-in state. */
  ClickedRetry: {},
  /** A row's Ready for review. */
  ClickedReadyForReview: { pullRequest: PullRequestTarget },
  /** A row's Merge: opens the merge dialog on the head commit the row shows. */
  ClickedMerge: { pullRequest: PullRequestTarget },
  /** The merge dialog asked to close: Cancel, its close button, Escape, a press outside. */
  RequestedCloseMergeDialog: {},
  SelectedMergeMethod: { method: MergeMethod },
  /** The merge dialog's Merge (or Enter). */
  SubmittedMergeForm: {},
  /** An action's answer; `key` is the row's pull request key. */
  SucceededRunThreadPullRequestAction: { key: Schema.String, output: PullRequestActionOutput },
  /** The action could not be asked for (the connection, a refusal by the page). */
  FailedRunThreadPullRequestAction: { key: Schema.String, message: Schema.String },
  /** A row's Retry after a failed action: sends the same action again. */
  ClickedRetryPullRequestAction: { pullRequest: PullRequestTarget },
  /** A row's Review new commits, after a merge refused because the head moved: reads the links again. */
  ClickedReviewNewCommits: { pullRequest: PullRequestTarget },
  /** A row's Fix checks: reads its failing checks, then puts a prompt in this thread's message box. */
  ClickedFixChecks: { pullRequest: PullRequestTarget },
  /** A row's Resolve conflicts: puts a prompt about the conflicts in this thread's message box. */
  ClickedResolveConflicts: { pullRequest: PullRequestTarget },
  SucceededReadFailingChecks: { key: Schema.String, failingChecks: Schema.Array(FailingCheck) },
  /** The checks could not be read: the prompt points at the pull request's page instead. */
  FailedReadFailingChecks: { key: Schema.String, message: Schema.String },
})
export type ThreadPullRequestsPanelMessage = typeof ThreadPullRequestsPanelMessage.Type
