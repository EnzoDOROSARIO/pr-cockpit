import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitPullRequestsLinkedThreads } from '../../contracts/pull-request-linked-threads-contract.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'

export class PullRequestLinkedThreadsUnreadable extends Schema.TaggedError<PullRequestLinkedThreadsUnreadable, { readonly brand: unique symbol }>()(
  'PullRequestLinkedThreadsUnreadable',
  { message: Schema.String },
) {}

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
