import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitThreadsPullRequests, ThreadPullRequestsOutput } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import type { ThreadId } from '../../../plugin/domain/thread-pull-request-link.ts'

/**
 * A thread's linked pull requests: `prCockpit.threads.pullRequests` through the page's `KernelClient`. The server
 * answers from its link store (no forge call), so it is cheap to read again; the Linked pull requests panel holds the
 * answer and decides when (thread-pull-requests-panel.ts).
 */

/** One answer and when it reached the page (epoch milliseconds, from the `Clock`): what the panel ages its times from. */
export const ThreadPullRequestsPage = Schema.Struct({
  answer: ThreadPullRequestsOutput,
  receivedAtMillis: Schema.Int,
})
export type ThreadPullRequestsPage = typeof ThreadPullRequestsPage.Type

/** The thread's links could not be asked for (the connection, a refusal) or read (the link store), in the page's words. */
export class ThreadPullRequestsUnreadable extends Schema.TaggedError<ThreadPullRequestsUnreadable, { readonly brand: unique symbol }>()(
  'ThreadPullRequestsUnreadable',
  { message: Schema.String },
) {}

/** Reads the thread's linked pull requests, stamped with when the answer arrived. */
export const readThreadPullRequests = Effect.fn('readThreadPullRequests')(function* (threadId: ThreadId) {
  const client = yield* KernelClient
  const answer = yield* client.invoke(prCockpitThreadsPullRequests, { threadId }).pipe(
    Effect.mapError(
      error =>
        new ThreadPullRequestsUnreadable({
          message: error._tag === 'PrCockpitThreadLinksUnavailable' ? `${error.message}. ${error.hint}` : explainError(error).text,
        }),
    ),
  )
  const receivedAtMillis = yield* Effect.clockWith(clock => clock.currentTimeMillis)
  return { answer, receivedAtMillis } satisfies ThreadPullRequestsPage
})
