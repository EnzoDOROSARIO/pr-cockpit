import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { PullRequestActionOutput } from '../../contracts/pull-request-action-contract.ts'
import { PullRequestLinkedThreadsOutput } from '../../contracts/pull-request-linked-threads-contract.ts'
import { StartPullRequestThreadOutput } from '../../contracts/pull-request-start-thread-contract.ts'
import { RefetchReason } from '../../contracts/pull-request-refresh-contracts.ts'
import { MergeMethod } from '../../domain/forge-capabilities.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { PullRequestChecksPage, PullRequestChecksUnreadable } from '../queries/get-pull-request-checks.ts'
import { PullRequestDetailPage, PullRequestDetailUnreadable } from '../queries/get-pull-request-detail.ts'
import { PullRequestLinkedThreadsUnreadable } from '../queries/list-pull-request-linked-threads.ts'

export const PullRequestDetailPanelMessage = UiSchema.TaggedEnum({
  CompletedReadPullRequestPanelParams: { params: Schema.Record(Schema.String, Schema.String) },
  SucceededReadPullRequestDetail: { page: PullRequestDetailPage },
  FailedReadPullRequestDetail: { failure: PullRequestDetailUnreadable },
  SucceededReadPullRequestChecks: { page: PullRequestChecksPage },
  FailedReadPullRequestChecks: { failure: PullRequestChecksUnreadable },
  SucceededReadPullRequestLinkedThreads: { output: PullRequestLinkedThreadsOutput },
  FailedReadPullRequestLinkedThreads: { failure: PullRequestLinkedThreadsUnreadable },
  TickedDetailTimer: {},
  TickedChecksTimer: {},
  ClickedRefresh: {},
  ClickedRetry: {},
  SucceededRefreshPullRequest: {},
  FailedRefreshPullRequest: { message: Schema.String },
  ClickedCopyLink: { url: Schema.String },
  SucceededCopyPullRequestLink: {},
  FailedCopyPullRequestLink: { message: Schema.String },
  SignalledRefetch: { reason: RefetchReason, pullRequest: Schema.NullOr(PullRequestTarget) },
  FocusedWindow: {},
  CompletedCheckPullRequestDetailAge: { stale: Schema.Boolean },
  ClickedReadyForReview: {},
  ClickedMerge: {},
  RequestedCloseMergeDialog: {},
  SelectedMergeMethod: { method: MergeMethod },
  SubmittedMergeForm: {},
  SucceededRunPullRequestAction: { output: PullRequestActionOutput },
  FailedRunPullRequestAction: { message: Schema.String },
  ClickedRetryPullRequestAction: {},
  ClickedReviewNewCommits: {},
  ClickedFixChecks: {},
  ClickedResolveConflicts: {},
  ClickedStartThread: {},
  SucceededStartPullRequestThread: { output: StartPullRequestThreadOutput },
  FailedStartPullRequestThread: { message: Schema.String },
})
export type PullRequestDetailPanelMessage = typeof PullRequestDetailPanelMessage.Type
