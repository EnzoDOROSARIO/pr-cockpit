import { Effect, Option, Schema } from 'effect'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ReviewDrafts } from './pull-request-review-message.ts'

/**
 * Unsent review text, kept in this browser per pull request so that closing the panel or reloading the page loses
 * nothing. A browser that refuses storage (private window, full quota) only keeps it as long as the panel is open.
 */

const StoredDrafts = Schema.fromJsonString(ReviewDrafts)
const decodeStoredDrafts = Schema.decodeUnknownOption(StoredDrafts)
const encodeStoredDrafts = Schema.encodeSync(StoredDrafts)

const noDrafts: ReviewDrafts = { comments: [], texts: [] }

export const reviewDraftsStorageKey = (target: PullRequestTarget): string => `pr-cockpit:review-drafts:v1:${pullRequestTargetKey(target)}`

/** An edit starts from the comment as the forge has it, so a kept one could bring an older text back over a newer. */
const worthKeeping = (drafts: ReviewDrafts): ReviewDrafts => ({
  comments: drafts.comments,
  texts: drafts.texts.filter(({ field, text }) => field._tag !== 'Edit' && text.trim() !== ''),
})

/** Reading storage throws where the browser forbids it. */
const withStorage = <A>(access: (storage: Storage) => A, refused: A): Effect.Effect<A> =>
  Effect.try({ try: () => access(globalThis.localStorage), catch: () => 'refused' as const }).pipe(Effect.orElseSucceed(() => refused))

export const readReviewDrafts = (target: PullRequestTarget): Effect.Effect<ReviewDrafts> =>
  withStorage(storage => storage.getItem(reviewDraftsStorageKey(target)), null).pipe(
    Effect.map(stored => Option.getOrElse(decodeStoredDrafts(stored), () => noDrafts)),
  )

export const keepReviewDrafts = (target: PullRequestTarget, drafts: ReviewDrafts): Effect.Effect<void> =>
  withStorage(storage => {
    const kept = worthKeeping(drafts)
    if (kept.comments.length === 0 && kept.texts.length === 0) {
      storage.removeItem(reviewDraftsStorageKey(target))
    } else {
      storage.setItem(reviewDraftsStorageKey(target), encodeStoredDrafts(kept))
    }
  }, undefined)
