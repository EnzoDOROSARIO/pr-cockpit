import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { PullRequestActivity, ReviewThreadCommentsPage } from '../domain/pull-request-activity.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

export const PullRequestActivityOutput = Schema.TaggedUnion({
  Found: {
    activity: PullRequestActivity,
    fetchedAt: Schema.DateTimeUtcFromString,
  },
  ...pullRequestReadFailures,
})
export type PullRequestActivityOutput = typeof PullRequestActivityOutput.Type

export const prCockpitPullRequestsActivity = defineOperation({
  id: 'prCockpit.pullRequests.activity',
  kind: 'query',
  description:
    'The review conversation of one pull request for the PR Cockpit Pull request panel: its comments, submitted reviews, review threads with their place in the diff and their resolved and outdated state, reactions, and what the viewer may do in the review; or a sign-in, not-found or forge failure outcome. Answers are shared for 60 seconds, or until the pull request is seen to change. Read-only.',
  input: PullRequestTarget,
  output: PullRequestActivityOutput,
})

export const ReviewThreadCommentsInput = Schema.Struct({
  pullRequest: PullRequestTarget,
  threadId: Schema.NonEmptyString,
  cursor: Schema.NonEmptyString,
})
export type ReviewThreadCommentsInput = typeof ReviewThreadCommentsInput.Type

export const ReviewThreadCommentsOutput = Schema.TaggedUnion({
  Found: { page: ReviewThreadCommentsPage },
  ...pullRequestReadFailures,
})
export type ReviewThreadCommentsOutput = typeof ReviewThreadCommentsOutput.Type

export const prCockpitPullRequestsThreadComments = defineOperation({
  id: 'prCockpit.pullRequests.threadComments',
  kind: 'query',
  description:
    'The next comments of one long review thread, after the cursor the PR Cockpit Pull request panel holds; or a sign-in, not-found or forge failure outcome. Read from the forge each time. Read-only.',
  input: ReviewThreadCommentsInput,
  output: ReviewThreadCommentsOutput,
})
