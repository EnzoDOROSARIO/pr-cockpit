import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Option, Schema } from 'effect'
import { prCockpitPullRequestsList, PullRequestListOutput } from '../../../plugin/contracts/pull-request-list-contract.ts'
import type { PullRequestListCursor } from '../../../plugin/contracts/pull-request-list-contract.ts'
import type { PullRequestListEntry } from '../../../plugin/domain/pull-request.ts'
import { ListPullRequestsArgs } from '../pull-requests/pull-request-list-params.ts'

/**
 * The PR list, read page by page: `prCockpit.pullRequests.list` through the page's `KernelClient`, the next page from
 * the cursor the previous answer handed back ("Load more" appends). The Pull requests panel holds the pages it read in
 * its Model and decides when to read again (pull-request-list-panel.ts).
 */

/** One answer of the list and when it reached the page (epoch milliseconds, from the `Clock`): what ages it. */
export const PullRequestListPage = Schema.Struct({
  answer: PullRequestListOutput,
  receivedAtMillis: Schema.Int,
})
export type PullRequestListPage = typeof PullRequestListPage.Type

/** Every page read so far for one set of args, the first page first. */
export const PullRequestListPages = Schema.Struct({
  args: ListPullRequestsArgs,
  pages: Schema.Array(PullRequestListPage),
})
export type PullRequestListPages = typeof PullRequestListPages.Type

/** The list could not be read: what failed, in the page's words, and what to do when the server says (`hint`). */
export class PullRequestListUnreadable extends Schema.TaggedError<PullRequestListUnreadable, { readonly brand: unique symbol }>()('PullRequestListUnreadable', {
  message: Schema.String,
  hint: Schema.NullOr(Schema.String),
}) {}

/** The cursor of the page after `page`, when the answer says more match. */
export const nextPullRequestListCursorOf = (page: PullRequestListPage): Option.Option<PullRequestListCursor> =>
  page.answer._tag === 'Listed' && page.answer.hasMore && page.answer.cursor !== null ? Option.some(page.answer.cursor) : Option.none()

/** The rows of every page, in page order. */
export const pullRequestListItemsOf = (pages: ReadonlyArray<PullRequestListPage>): ReadonlyArray<PullRequestListEntry> =>
  pages.flatMap(page => (page.answer._tag === 'Listed' ? page.answer.entries : []))

/** Reads one page of the list for `args`: the first, or the one after `cursor`. */
export const readPullRequestListPage = Effect.fn('readPullRequestListPage')(function* (
  args: ListPullRequestsArgs,
  cursor: Option.Option<PullRequestListCursor>,
) {
  const client = yield* KernelClient
  const answer = yield* client
    .invoke(prCockpitPullRequestsList, Option.match(cursor, { onNone: () => args, onSome: after => ({ ...args, cursor: after }) }))
    .pipe(
      Effect.mapError(error =>
        error._tag === 'PrCockpitProjectsUnavailable'
          ? new PullRequestListUnreadable({ message: error.message, hint: error.hint })
          : new PullRequestListUnreadable({ message: explainError(error).text, hint: null }),
      ),
    )
  const receivedAtMillis = yield* Effect.clockWith(clock => clock.currentTimeMillis)
  return { answer, receivedAtMillis } satisfies PullRequestListPage
})
