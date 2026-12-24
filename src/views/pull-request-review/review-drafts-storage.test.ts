import { afterEach, describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { vi } from 'vitest'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import type { ReviewDrafts } from './pull-request-review-message.ts'
import { keepReviewDrafts, readReviewDrafts, reviewDraftsStorageKey } from './review-drafts-storage.ts'

const target = makePullRequestTarget(7)
const none: ReviewDrafts = { comments: [], texts: [] }
const drafts: ReviewDrafts = {
  comments: [{ anchor: { path: 'src/queue.ts', start: null, end: { side: 'new', line: 2 } }, quote: 'const open = true', body: 'Why open?' }],
  texts: [{ field: { _tag: 'Reply', threadId: 'thread-1' }, text: 'Because' }],
}

/** A browser's storage: strings by key. */
const useStorage = (): ReadonlyMap<string, string> => {
  const held = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  })
  return held
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('review drafts storage', () => {
  it.effect('gives back what was kept for a pull request, and nothing for another', () =>
    Effect.gen(function* () {
      useStorage()
      yield* keepReviewDrafts(target, drafts)
      expect(yield* readReviewDrafts(target)).toEqual(drafts)
      expect(yield* readReviewDrafts(makePullRequestTarget(8))).toEqual(none)
    }),
  )

  it.effect('keeps no edit nor blank text, and leaves nothing behind once all is sent', () =>
    Effect.gen(function* () {
      const held = useStorage()
      yield* keepReviewDrafts(target, {
        ...drafts,
        texts: [...drafts.texts, { field: { _tag: 'Edit', commentId: 'c', place: 'thread' }, text: 'mine' }, { field: { _tag: 'Comment' }, text: ' ' }],
      })
      expect(yield* readReviewDrafts(target)).toEqual(drafts)
      yield* keepReviewDrafts(target, none)
      expect(held.size).toBe(0)
    }),
  )

  it.effect('starts empty when what is kept cannot be read, or the browser refuses storage', () =>
    Effect.gen(function* () {
      useStorage()
      globalThis.localStorage.setItem(reviewDraftsStorageKey(target), '{"comments":1}')
      expect(yield* readReviewDrafts(target)).toEqual(none)

      vi.stubGlobal('localStorage', undefined)
      yield* keepReviewDrafts(target, drafts)
      expect(yield* readReviewDrafts(target)).toEqual(none)
    }),
  )
})
