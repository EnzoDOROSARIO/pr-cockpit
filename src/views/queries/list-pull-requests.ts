import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Option, Schema } from 'effect'
import { prCockpitPullRequestsList, PullRequestListOutput } from '../../contracts/pull-request-list-contract.ts'
import type { PullRequestListCursor } from '../../contracts/pull-request-list-contract.ts'
import { mergePullRequestReads } from '../../domain/involvement-groups.ts'
import type { PullRequestListEntry } from '../../domain/pull-request.ts'
import { ListPullRequestsArgs } from '../pull-requests/pull-request-list-params.ts'

export const PullRequestListPage = Schema.Struct({
  answer: PullRequestListOutput,
  receivedAtMillis: Schema.Int,
})
export type PullRequestListPage = typeof PullRequestListPage.Type

export const PullRequestListPages = Schema.Struct({
  args: ListPullRequestsArgs,
  pages: Schema.Array(PullRequestListPage),
})
export type PullRequestListPages = typeof PullRequestListPages.Type

export class PullRequestListUnreadable extends Schema.TaggedError<PullRequestListUnreadable, { readonly brand: unique symbol }>()('PullRequestListUnreadable', {
  message: Schema.String,
  hint: Schema.NullOr(Schema.String),
}) {}

export const nextPullRequestListCursorOf = (page: PullRequestListPage): Option.Option<PullRequestListCursor> =>
  page.answer._tag === 'Listed' && page.answer.hasMore && page.answer.cursor !== null ? Option.some(page.answer.cursor) : Option.none()

/** The first page holds complete groups, so later pages repeat some of its pull requests, without what only its reads could tell. */
export const pullRequestListItemsOf = (pages: ReadonlyArray<PullRequestListPage>): ReadonlyArray<PullRequestListEntry> =>
  mergePullRequestReads(pages.flatMap(page => (page.answer._tag === 'Listed' ? page.answer.entries : [])))

export const readPullRequestListPage = Effect.fn('readPullRequestListPage')(function* (
  args: ListPullRequestsArgs,
  cursor: Option.Option<PullRequestListCursor>,
) {
  const client = yield* KernelClient
  const answer = yield* client
    .invoke(
      prCockpitPullRequestsList,
      Option.match(cursor, { onNone: () => ({ ...args, completeGroups: true }), onSome: after => ({ ...args, cursor: after }) }),
    )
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
