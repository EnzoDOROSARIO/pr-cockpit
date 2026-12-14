import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { LinkedThread } from '../domain/thread-pull-request-link.ts'
import { PrCockpitThreadLinksUnavailable } from './thread-pull-requests-contracts.ts'

/**
 * `prCockpit.pullRequests.linkedThreads`: the NOTREcode threads a pull request is linked to, the reverse of
 * `prCockpit.threads.pullRequests`, for the Pull request panel's Fix checks and Resolve conflicts (which hand a prompt to
 * the most recently linked thread). Views import these Schemas; the server implements it in
 * src/server/thread-links/thread-pull-requests.ts.
 */

/** The threads linked to the pull request: most recently linked first, dismissed links, archived and deleted threads left out. */
export const PullRequestLinkedThreadsOutput = Schema.Struct({
  threads: Schema.Array(LinkedThread),
})
export type PullRequestLinkedThreadsOutput = typeof PullRequestLinkedThreadsOutput.Type

export const prCockpitPullRequestsLinkedThreads = defineOperation({
  id: 'prCockpit.pullRequests.linkedThreads',
  kind: 'query',
  description:
    'The NOTREcode threads one pull request is linked to, for the PR Cockpit Pull request panel: each thread’s id and title, most recently linked first; dismissed links and archived or deleted threads left out. Read-only.',
  input: PullRequestTarget,
  output: PullRequestLinkedThreadsOutput,
  error: PrCockpitThreadLinksUnavailable,
})
