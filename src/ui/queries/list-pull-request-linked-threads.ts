import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitPullRequestsLinkedThreads } from '../../../plugin/contracts/pull-request-linked-threads-contract.ts'
import type { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'

/**
 * The NOTREcode threads one pull request is linked to: `prCockpit.pullRequests.linkedThreads` through the page's
 * `KernelClient`, for the Pull request panel's Fix checks and Resolve conflicts. The server answers from its link store
 * and NOTREcode's threads (no forge call).
 */

/** The linked threads could not be asked for (the connection, a refusal) or read (the link store, NOTREcode's threads), in the page's words. */
export class PullRequestLinkedThreadsUnreadable extends Schema.TaggedError<PullRequestLinkedThreadsUnreadable, { readonly brand: unique symbol }>()(
  'PullRequestLinkedThreadsUnreadable',
  { message: Schema.String },
) {}

/** Reads the threads the pull request is linked to, most recently linked first. */
export const readPullRequestLinkedThreads = Effect.fn('readPullRequestLinkedThreads')(function* (target: PullRequestTarget) {
  const client = yield* KernelClient
  return yield* client.invoke(prCockpitPullRequestsLinkedThreads, target).pipe(
    Effect.mapError(
      error =>
        new PullRequestLinkedThreadsUnreadable({
          message: error._tag === 'PrCockpitThreadLinksUnavailable' ? `${error.message}. ${error.hint}` : explainError(error).text,
        }),
    ),
  )
})
