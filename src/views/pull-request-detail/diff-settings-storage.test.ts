import { afterEach, describe, expect, it } from '@effect/vitest'
import { Effect, Fiber, Stream } from 'effect'
import { vi } from 'vitest'
import { useBrowserPage } from '../testing/browser-page.ts'
import {
  DIFF_SETTINGS_STORAGE_KEY as key,
  defaultDiffSettings,
  diffSettingsChanges,
  readDiffSettings,
  readDiffSettingsFrom,
  tryToKeepDiffSettings,
} from './diff-settings-storage.ts'

const heardDuring = (doing: Effect.Effect<unknown, unknown>) =>
  Effect.gen(function* () {
    const listening = yield* diffSettingsChanges.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped({ startImmediately: true }))
    yield* Effect.yieldNow
    yield* doing
    return [...(yield* Fiber.join(listening))]
  })

const storageEvent = (name: string | null) => Object.assign(new Event('storage'), { key: name, oldValue: null, newValue: null })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('diff settings storage', () => {
  it.effect('gives the defaults when nothing is kept', () =>
    Effect.gen(function* () {
      useBrowserPage()
      expect(yield* readDiffSettings).toEqual(defaultDiffSettings)
      expect(defaultDiffSettings).toEqual({ wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: false })
    }),
  )

  it.effect('keeps a choice and reads it back', () =>
    Effect.gen(function* () {
      const held = useBrowserPage()
      yield* tryToKeepDiffSettings({ wrapLines: false, hideTestFiles: true, hideWhitespaceChanges: true, showFileTree: false })
      expect(held.get(key)).toBe('{"wrapLines":false,"hideTestFiles":true,"hideWhitespaceChanges":true,"showFileTree":false}')
      expect(yield* readDiffSettings).toEqual({ wrapLines: false, hideTestFiles: true, hideWhitespaceChanges: true, showFileTree: false })
      yield* tryToKeepDiffSettings({ wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: false })
      expect(yield* readDiffSettings).toEqual({ wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: false })
    }),
  )

  it('gives the defaults for unreadable storage and each missing or bad field', () => {
    for (const stored of ['{', '[]', '"x"', 'null', '{}', '{"wrapLines":"no"}', '{"wrapLines":null,"hideTestFiles":3}', '{"hideWhitespaceChanges":"yes"}']) {
      expect(readDiffSettingsFrom(stored)).toEqual(defaultDiffSettings)
    }
    expect(readDiffSettingsFrom('{"wrapLines":false}')).toEqual({ wrapLines: false, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: false })
    expect(readDiffSettingsFrom('{"hideTestFiles":true}')).toEqual({ wrapLines: true, hideTestFiles: true, hideWhitespaceChanges: false, showFileTree: false })
    expect(readDiffSettingsFrom('{"hideWhitespaceChanges":true}')).toEqual({
      wrapLines: true,
      hideTestFiles: false,
      hideWhitespaceChanges: true,
      showFileTree: false,
    })
    expect(readDiffSettingsFrom('{"showFileTree":true}')).toEqual({ wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: true })
    expect(readDiffSettingsFrom('{"wrapLines":false,"hideTestFiles":"no","hideWhitespaceChanges":true}')).toEqual({
      wrapLines: false,
      hideTestFiles: false,
      hideWhitespaceChanges: true,
      showFileTree: false,
    })
  })

  it.effect('gives the defaults when the browser refuses to read its storage and ignores a failed write', () =>
    Effect.gen(function* () {
      vi.stubGlobal('localStorage', {
        getItem: () => {
          throw new Error('blocked')
        },
        setItem: () => {
          throw new Error('full')
        },
      })
      expect(yield* readDiffSettings).toEqual(defaultDiffSettings)
      yield* tryToKeepDiffSettings({ wrapLines: false, hideTestFiles: true, hideWhitespaceChanges: true, showFileTree: false })
    }),
  )

  it.effect('tells the other panels of the page and hears another window, reading unreadable values as defaults', () =>
    Effect.gen(function* () {
      const held = useBrowserPage()
      expect(yield* heardDuring(tryToKeepDiffSettings({ wrapLines: false, hideTestFiles: true, hideWhitespaceChanges: true, showFileTree: false }))).toEqual([
        { wrapLines: false, hideTestFiles: true, hideWhitespaceChanges: true, showFileTree: false },
      ])
      held.set(key, '{"wrapLines":true,"hideTestFiles":false,"hideWhitespaceChanges":true}')
      expect(yield* heardDuring(Effect.sync(() => globalThis.window.dispatchEvent(storageEvent(key))))).toEqual([
        { wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: true, showFileTree: false },
      ])
      held.set(key, 'not json')
      expect(yield* heardDuring(Effect.sync(() => globalThis.window.dispatchEvent(storageEvent(key))))).toEqual([
        { wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: false },
      ])
      held.clear()
      expect(yield* heardDuring(Effect.sync(() => globalThis.window.dispatchEvent(storageEvent(null))))).toEqual([
        { wrapLines: true, hideTestFiles: false, hideWhitespaceChanges: false, showFileTree: false },
      ])
    }),
  )
})
