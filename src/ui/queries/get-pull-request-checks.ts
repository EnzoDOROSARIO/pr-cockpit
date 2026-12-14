import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitPullRequestsChecks, PullRequestChecksOutput } from '../../../plugin/contracts/pull-request-checks-contract.ts'
import type { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'

/**
 * Every check on one pull request's head commit: `prCockpit.pullRequests.checks` through the page's `KernelClient`. The
 * Pull request panel holds the answer and reads it again while the page shows every 45 seconds while a check runs or
 * waits for an action, or before any check has reported (CI that has not started yet), and every 60 seconds otherwise
 * (`pullRequestChecksReadAgainMillis`).
 */

/** One checks answer and when it reached the page (epoch milliseconds, from the `Clock`). */
export const PullRequestChecksPage = Schema.Struct({
  answer: PullRequestChecksOutput,
  receivedAtMillis: Schema.Int,
})
export type PullRequestChecksPage = typeof PullRequestChecksPage.Type

/** The checks could not be asked for at all (the connection, a refusal), in the page's words. */
export class PullRequestChecksUnreadable extends Schema.TaggedError<PullRequestChecksUnreadable, { readonly brand: unique symbol }>()(
  'PullRequestChecksUnreadable',
  { message: Schema.String },
) {}

/** Checks that are still moving: one runs or waits for an action, or none has reported yet. */
const checksStillMoving = (page: PullRequestChecksPage): boolean =>
  page.answer._tag === 'Found' &&
  (page.answer.checks.checks.length === 0 || page.answer.checks.checks.some(check => check.status === 'pending' || check.status === 'action-required'))

/**
 * How long until the checks are read again, in milliseconds, from the last answer the panel holds (kept through a failed
 * read; `null` before the first): 45 seconds while they are still moving, 60 seconds once every check has settled or
 * while there is no answer yet.
 */
export const pullRequestChecksReadAgainMillis = (last: PullRequestChecksPage | null): number => (last !== null && checksStillMoving(last) ? 45_000 : 60_000)

/** Reads every check on the pull request's head commit, stamped with when the answer arrived. */
export const readPullRequestChecks = Effect.fn('readPullRequestChecks')(function* (target: PullRequestTarget) {
  const client = yield* KernelClient
  const answer = yield* client
    .invoke(prCockpitPullRequestsChecks, target)
    .pipe(Effect.mapError(error => new PullRequestChecksUnreadable({ message: explainError(error).text })))
  const receivedAtMillis = yield* Effect.clockWith(clock => clock.currentTimeMillis)
  return { answer, receivedAtMillis } satisfies PullRequestChecksPage
})
