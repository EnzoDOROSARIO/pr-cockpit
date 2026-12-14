import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { PullRequestAction } from '../domain/pull-request-action.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

/**
 * `prCockpit.pullRequests.runAction`: runs one action on a pull request through its forge (mark ready, merge), for PR
 * Cockpit's own views only. It is a `View` exposure, never an agent or MCP tool: an agent cannot merge through it. Views
 * import these Schemas to call it and decode its answer; the server implements it in
 * src/server/pull-requests/pull-request-actions.ts.
 */

/** Which pull request, and what to do to it. */
export const RunPullRequestActionInput = Schema.Struct({
  pullRequest: PullRequestTarget,
  action: PullRequestAction,
})
export type RunPullRequestActionInput = typeof RunPullRequestActionInput.Type

/**
 * What running the action did: done; refused because the head moved since the person looked (`headSha` is the new
 * head); refused because the forge cannot run it or the viewer may not (`NotPermitted`); refused by the forge for
 * another reason it gave, such as a conflict or the repository's rules (`Blocked`); or why the pull request could not
 * be read or acted on (a sign-in, not found, a host no forge serves, a forge that failed).
 */
export const PullRequestActionOutput = Schema.TaggedUnion({
  Done: {},
  HeadMoved: { headSha: Schema.String },
  NotPermitted: { message: Schema.String },
  Blocked: { message: Schema.String },
  ...pullRequestReadFailures,
})
export type PullRequestActionOutput = typeof PullRequestActionOutput.Type

export const prCockpitPullRequestsRunAction = defineOperation({
  id: 'prCockpit.pullRequests.runAction',
  kind: 'mutation',
  description:
    'Runs one action on a pull request for the PR Cockpit views: marks a draft ready for review, or merges it with a method the repository allows, pinned to the head commit the person saw (refused when the head moved). Checks the forge’s capabilities and the viewer’s permissions on a fresh read first; afterwards forgets the shared answers about it, reads its thread links again and tells every open view to read again. Runs only when the user asked, from a PR Cockpit view; never an agent tool.',
  input: RunPullRequestActionInput,
  output: PullRequestActionOutput,
})
