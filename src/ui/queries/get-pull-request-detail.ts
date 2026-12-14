import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitPullRequestsDetail, PullRequestDetailOutput } from '../../../plugin/contracts/pull-request-detail-contract.ts'
import type { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'

/**
 * One pull request in full: `prCockpit.pullRequests.detail` through the page's `KernelClient`. The Pull request panel
 * holds the answer in its Model and decides when to read again (pull-request-detail-panel.ts).
 */

/** One detail answer and when it reached the page (epoch milliseconds, from the `Clock`): what ages it. */
export const PullRequestDetailPage = Schema.Struct({
  answer: PullRequestDetailOutput,
  receivedAtMillis: Schema.Int,
})
export type PullRequestDetailPage = typeof PullRequestDetailPage.Type

/** The detail could not be asked for at all (the connection, a refusal), in the page's words. */
export class PullRequestDetailUnreadable extends Schema.TaggedError<PullRequestDetailUnreadable, { readonly brand: unique symbol }>()(
  'PullRequestDetailUnreadable',
  { message: Schema.String },
) {}

/** Reads one pull request, stamped with when the answer arrived. */
export const readPullRequestDetail = Effect.fn('readPullRequestDetail')(function* (target: PullRequestTarget) {
  const client = yield* KernelClient
  const answer = yield* client
    .invoke(prCockpitPullRequestsDetail, target)
    .pipe(Effect.mapError(error => new PullRequestDetailUnreadable({ message: explainError(error).text })))
  const receivedAtMillis = yield* Effect.clockWith(clock => clock.currentTimeMillis)
  return { answer, receivedAtMillis } satisfies PullRequestDetailPage
})
