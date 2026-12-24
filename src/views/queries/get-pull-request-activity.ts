import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitPullRequestsActivity, PullRequestActivityOutput } from '../../contracts/pull-request-activity-contract.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'

export const PullRequestActivityPage = Schema.Struct({ answer: PullRequestActivityOutput, receivedAtMillis: Schema.Int })
export type PullRequestActivityPage = typeof PullRequestActivityPage.Type

export class PullRequestActivityUnreadable extends Schema.TaggedError<PullRequestActivityUnreadable, { readonly brand: unique symbol }>()(
  'PullRequestActivityUnreadable',
  { message: Schema.String },
) {}

export const readPullRequestActivity = Effect.fn('readPullRequestActivity')(function* (target: PullRequestTarget) {
  const client = yield* KernelClient
  const answer = yield* client
    .invoke(prCockpitPullRequestsActivity, target)
    .pipe(Effect.mapError(error => new PullRequestActivityUnreadable({ message: explainError(error).text })))
  const receivedAtMillis = yield* Effect.clockWith(clock => clock.currentTimeMillis)
  return { answer, receivedAtMillis } satisfies PullRequestActivityPage
})
