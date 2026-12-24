import type { Html } from '@effect/ui/html'
import type { PullRequestActivity, ReviewPermissions } from '../../domain/pull-request-activity.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { HandoffThread } from '../pull-request-actions/pull-request-action-state.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import type { PullRequestActivityPage, PullRequestActivityUnreadable } from '../queries/get-pull-request-activity.ts'
import { readFailureMessage } from '../queries/read-failure-message.ts'
import type { RemoteAnswer } from '../queries/remote-answer.ts'
import type { ReviewMessage } from './pull-request-review-message.ts'
import type { PullRequestReviewState, ReviewFacts } from './pull-request-review-state.ts'

/** The review is drawn inside the Pull request panel, which hands every review message on to `reviewAfter`. */
export type ReviewH = Html.H<PullRequestDetailPanelMessage>

export const reviewing = (message: ReviewMessage) => PullRequestDetailPanelMessage.GotReviewMessage({ message })

/** What every part of the review draws with. */
export interface ReviewContext {
  readonly review: PullRequestReviewState
  readonly pullRequest: PullRequestTarget
  /** The pull request on its forge, where the person can check what arrived. */
  readonly pullRequestUrl: string
  readonly newCommits: ReviewFacts['newCommits']
  /** The head commit last heard of, which a verdict must be on to be current. */
  readonly newestHeadSha: string | null
  readonly permissions: ReviewPermissions
  readonly nowMillis: number
  /** The linked thread a finding can be handed to. */
  readonly handoff: HandoffThread | null
}

export type ActivityDisplay =
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Found'; readonly activity: PullRequestActivity; readonly receivedAtMillis: number; readonly refetchFailure: string | null }
  | { readonly _tag: 'Failed'; readonly message: string }

/** Until the conversation is read, nothing can be written. */
export const noReviewPermissions: ReviewPermissions = { comment: false, verdicts: [], requestReviewers: false, approvalCounts: false }

const displayOfPage = (page: PullRequestActivityPage, refetchFailure: string | null): ActivityDisplay =>
  page.answer._tag === 'Found'
    ? { _tag: 'Found', activity: page.answer.activity, receivedAtMillis: page.receivedAtMillis, refetchFailure }
    : { _tag: 'Failed', message: readFailureMessage(page.answer) }

export const displayPullRequestActivity = (result: RemoteAnswer<PullRequestActivityPage, PullRequestActivityUnreadable>): ActivityDisplay => {
  switch (result._tag) {
    case 'Initial':
      return { _tag: 'Loading' }
    case 'Success':
      return displayOfPage(result.value, null)
    case 'Failure':
      return result.previous === null ? { _tag: 'Failed', message: result.failure.message } : displayOfPage(result.previous, result.failure.message)
  }
}
