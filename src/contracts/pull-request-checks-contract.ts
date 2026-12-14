import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { PullRequestChecks } from '../domain/pull-request-checks.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

/**
 * `prCockpit.pullRequests.checks`: every check on one pull request's head commit, for the Pull request panel. Views
 * import these Schemas to call it and decode its answer; the server implements it in
 * src/server/pull-requests/pull-request-details.ts.
 */

/** The checks' answer: every check and their rollup, or why they could not be read. */
export const PullRequestChecksOutput = Schema.TaggedUnion({
  Found: {
    checks: PullRequestChecks,
    /** When the forge was read: checks are shared for 15 seconds. */
    fetchedAt: Schema.DateTimeUtcFromString,
  },
  ...pullRequestReadFailures,
})
export type PullRequestChecksOutput = typeof PullRequestChecksOutput.Type

export const prCockpitPullRequestsChecks = defineOperation({
  id: 'prCockpit.pullRequests.checks',
  kind: 'query',
  description:
    'Every check (CI job or commit status) on one pull request’s head commit for the PR Cockpit Pull request panel: name, status, required flag, details link and times, with their rollup; or a sign-in, not-found or forge failure outcome. Answers are shared for 15 seconds. Read-only.',
  input: PullRequestTarget,
  output: PullRequestChecksOutput,
})
