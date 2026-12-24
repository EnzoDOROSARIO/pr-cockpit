import { Effect, Option, Queue, Schema, Stream } from 'effect'

export class BrowserStorageRefused extends Schema.TaggedError<BrowserStorageRefused, { readonly brand: unique symbol }>()('BrowserStorageRefused', {}) {}

/** Reaching the storage throws where the browser forbids it, and writing to it when it is full. */
export const withBrowserStorage = <A>(access: (storage: Storage) => A): Effect.Effect<A, BrowserStorageRefused> =>
  Effect.try({ try: () => access(globalThis.localStorage), catch: () => new BrowserStorageRefused() })

const freeAsideKey = (storage: Storage, key: string): string => {
  let number = 1
  while (storage.getItem(`${key}:unreadable:${number}`) !== null) {
    number += 1
  }
  return `${key}:unreadable:${number}`
}

export interface StoredValue<A> {
  readonly value: A
  readonly setAsideAs: string | null
}

export const readOrSetAside = <A>(storage: Storage, key: string, decode: (stored: string) => Option.Option<A>, empty: A): StoredValue<A> => {
  const stored = storage.getItem(key)
  if (stored === null) {
    return { value: empty, setAsideAs: null }
  }
  const decoded = decode(stored)
  if (Option.isSome(decoded)) {
    return { value: decoded.value, setAsideAs: null }
  }
  const setAsideAs = freeAsideKey(storage, key)
  storage.setItem(setAsideAs, stored)
  storage.removeItem(key)
  return { value: empty, setAsideAs }
}

/** The browser's own `storage` event only reaches its other windows: `pageEvent` tells the panels of this page. */
export const storageChanges = <A>(options: {
  readonly pageEvent: string
  readonly inThisPage: (event: Event) => A | null
  readonly inAnotherWindow: (event: StorageEvent) => A | null
}) =>
  Stream.callback<A>(queue => {
    const hearInThisPage = (event: Event) => {
      const change = options.inThisPage(event)
      return change !== null && Queue.offerUnsafe(queue, change)
    }
    const hearInAnotherWindow = (event: StorageEvent) => {
      const change = options.inAnotherWindow(event)
      return change !== null && Queue.offerUnsafe(queue, change)
    }
    return Effect.acquireRelease(
      Effect.sync(() => {
        globalThis.window.addEventListener(options.pageEvent, hearInThisPage)
        globalThis.window.addEventListener('storage', hearInAnotherWindow)
      }),
      () =>
        Effect.sync(() => {
          globalThis.window.removeEventListener(options.pageEvent, hearInThisPage)
          globalThis.window.removeEventListener('storage', hearInAnotherWindow)
        }),
    )
  })
