import { Effect, Option, Queue, Schema, Stream } from 'effect'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ReviewDrafts, ReviewDraftsChange } from './pull-request-review-message.ts'
import { changesNothing, draftsWorthKeeping, noReviewDrafts, storedDraftsAfter } from './review-drafts-change.ts'

/**
 * Unsent review text, kept in this browser per pull request so that closing the panel or reloading the page loses
 * nothing. A browser that refuses storage (private window, full quota) only keeps it as long as the panel is open.
 */

const StoredDrafts = Schema.fromJsonString(ReviewDrafts)
const decodeStoredDrafts = Schema.decodeUnknownOption(StoredDrafts)
const encodeStoredDrafts = Schema.encodeSync(StoredDrafts)

export const reviewDraftsStorageKey = (target: PullRequestTarget): string => `pr-cockpit:review-drafts:v1:${pullRequestTargetKey(target)}`

export class ReviewDraftsStorageRefused extends Schema.TaggedError<ReviewDraftsStorageRefused, { readonly brand: unique symbol }>()(
  'ReviewDraftsStorageRefused',
  {},
) {}

/** Reaching the storage throws where the browser forbids it, and writing to it when it is full. */
const withStorage = <A>(access: (storage: Storage) => A): Effect.Effect<A, ReviewDraftsStorageRefused> =>
  Effect.try({ try: () => access(globalThis.localStorage), catch: () => new ReviewDraftsStorageRefused() })

const freeAsideKey = (storage: Storage, key: string): string => {
  let number = 1
  while (storage.getItem(`${key}:unreadable:${number}`) !== null) {
    number += 1
  }
  return `${key}:unreadable:${number}`
}

/** What is stored; what cannot be read is first put under a key of its own, which nothing writes over. */
const storedDrafts = (storage: Storage, key: string): { readonly drafts: ReviewDrafts; readonly setAsideAs: string | null } => {
  const stored = storage.getItem(key)
  if (stored === null) {
    return { drafts: noReviewDrafts, setAsideAs: null }
  }
  const drafts = decodeStoredDrafts(stored)
  if (Option.isSome(drafts)) {
    return { drafts: drafts.value, setAsideAs: null }
  }
  const setAsideAs = freeAsideKey(storage, key)
  storage.setItem(setAsideAs, stored)
  storage.removeItem(key)
  return { drafts: noReviewDrafts, setAsideAs }
}

/** The drafts kept for a pull request, and the storage key unreadable ones were set aside under. */
export const readReviewDrafts = (
  target: PullRequestTarget,
): Effect.Effect<{ readonly drafts: ReviewDrafts; readonly setAsideAs: string | null }, ReviewDraftsStorageRefused> =>
  withStorage(storage => storedDrafts(storage, reviewDraftsStorageKey(target)))

/** Tells the other panels of this page: the browser's own `storage` event only reaches its other windows. */
const DRAFTS_CHANGED_EVENT = 'pr-cockpit:review-drafts-changed'

export interface KeptReviewDrafts {
  /** The part of the change that is kept: neither blank text nor edits are. */
  readonly change: ReviewDraftsChange
  readonly setAsideAs: string | null
}

/** Writes what a panel changed since it last did, leaving what other panels and windows keep. */
export const keepReviewDrafts = (target: PullRequestTarget, change: ReviewDraftsChange): Effect.Effect<KeptReviewDrafts, ReviewDraftsStorageRefused> => {
  const kept: ReviewDraftsChange = { before: draftsWorthKeeping(change.before), after: draftsWorthKeeping(change.after) }
  if (changesNothing(kept)) {
    return Effect.succeed({ change: kept, setAsideAs: null })
  }
  const key = reviewDraftsStorageKey(target)
  return withStorage(storage => {
    const stored = storedDrafts(storage, key)
    const drafts = storedDraftsAfter(stored.drafts, kept)
    if (drafts.comments.length === 0 && drafts.texts.length === 0 && drafts.unanswered.length === 0) {
      storage.removeItem(key)
    } else {
      storage.setItem(key, encodeStoredDrafts(drafts))
    }
    return { change: kept, setAsideAs: stored.setAsideAs }
  }).pipe(Effect.tap(() => Effect.sync(() => globalThis.window.dispatchEvent(new CustomEvent(DRAFTS_CHANGED_EVENT, { detail: { key, change: kept } })))))
}

const isDraftsChanged = Schema.is(Schema.Struct({ key: Schema.String, change: ReviewDraftsChange }))

const changeInThisPage = (event: Event, key: string): ReviewDraftsChange | null => {
  const detail: unknown = 'detail' in event ? event.detail : null
  return isDraftsChanged(detail) && detail.key === key ? detail.change : null
}

const draftsInEvent = (stored: string | null): ReviewDrafts | null => (stored === null ? noReviewDrafts : Option.getOrNull(decodeStoredDrafts(stored)))

const changeInAnotherWindow = (event: StorageEvent, key: string): ReviewDraftsChange | null => {
  if (event.key !== key) {
    return null
  }
  const before = draftsInEvent(event.oldValue)
  const after = draftsInEvent(event.newValue)
  return before === null || after === null ? null : { before, after }
}

/** Every change kept for a pull request, by any panel of this page or another window; a panel hears its own too. */
export const reviewDraftsChanges = (target: PullRequestTarget) => {
  const key = reviewDraftsStorageKey(target)
  return Stream.callback<ReviewDraftsChange>(queue => {
    const inThisPage = (event: Event) => {
      const change = changeInThisPage(event, key)
      return change !== null && Queue.offerUnsafe(queue, change)
    }
    const inAnotherWindow = (event: StorageEvent) => {
      const change = changeInAnotherWindow(event, key)
      return change !== null && Queue.offerUnsafe(queue, change)
    }
    return Effect.acquireRelease(
      Effect.sync(() => {
        globalThis.window.addEventListener(DRAFTS_CHANGED_EVENT, inThisPage)
        globalThis.window.addEventListener('storage', inAnotherWindow)
      }),
      () =>
        Effect.sync(() => {
          globalThis.window.removeEventListener(DRAFTS_CHANGED_EVENT, inThisPage)
          globalThis.window.removeEventListener('storage', inAnotherWindow)
        }),
    )
  })
}
