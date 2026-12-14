import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { ForgeCapabilities } from '../domain/forge-capabilities.ts'
import { PullRequestDetail } from '../domain/pull-request-detail.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

/**
 * `prCockpit.pullRequests.detail`: one pull request in full, for the Pull request panel. Views import these Schemas to
 * call it and decode its answer; the server implements it in src/server/pull-requests/pull-request-details.ts.
 */

/** The detail's answer: the pull request with what its forge supports, or why it could not be read. */
export const PullRequestDetailOutput = Schema.TaggedUnion({
  Found: {
    detail: PullRequestDetail,
    /** The forge's name for a person (`GitHub`): what "Open on …" names. */
    forgeName: Schema.String,
    /** What the forge supports; a view narrows it with the detail's merge facts (`permittedPullRequestActions`). */
    capabilities: ForgeCapabilities,
    /** When the forge was read: details are shared for 60 seconds, 10 minutes once merged. */
    fetchedAt: Schema.DateTimeUtcFromString,
  },
  ...pullRequestReadFailures,
})
export type PullRequestDetailOutput = typeof PullRequestDetailOutput.Type

export const prCockpitPullRequestsDetail = defineOperation({
  id: 'prCockpit.pullRequests.detail',
  kind: 'query',
  description:
    'One pull request in full for the PR Cockpit Pull request panel: its state, description, reviewers, labels, counts, branches, head commit and merge facts, with the forge’s capabilities; or a sign-in, not-found or forge failure outcome. Answers are shared for 60 seconds (10 minutes once merged). Read-only.',
  input: PullRequestTarget,
  output: PullRequestDetailOutput,
})
