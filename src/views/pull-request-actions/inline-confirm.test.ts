import { describe, expect, it } from '@effect/vitest'
import { Effect, Fiber, Stream } from 'effect'
import { afterEach, vi } from 'vitest'
import {
  disarmInlineConfirm,
  expireInlineConfirm,
  INLINE_CONFIRM_EXPIRED_SUBSCRIPTION,
  INLINE_CONFIRM_MILLIS,
  INLINE_CONFIRM_OUTSIDE_SUBSCRIPTION,
  inlineConfirmExpiredKey,
  inlineConfirmForScope,
  inlineConfirmOutsideKey,
  inlineConfirmSubscriptions,
  isInlineConfirmArmed,
  listenForOutsidePointerPress,
  pressInlineConfirm,
} from './inline-confirm.ts'

const scopeKey = 'github.com/octo-org/octo-repo#7'
const otherScope = 'github.com/octo-org/octo-repo#8'

afterEach(() => {
  vi.unstubAllGlobals()
})

type PointerDownListener = (event: { readonly target?: unknown }) => void

interface FakeArmedNode {
  contains(other: unknown): boolean
}

class FakeDocument {
  readonly listeners: Array<{ readonly type: string; readonly listener: PointerDownListener }> = []
  nodes: ReadonlyArray<FakeArmedNode | null> = []

  querySelectorAll(): { item(index: number): FakeArmedNode | null } {
    return { item: index => this.nodes[index] ?? null }
  }

  addEventListener(type: string, listener: PointerDownListener) {
    this.listeners.push({ type, listener })
  }

  removeEventListener(type: string, listener: PointerDownListener) {
    const index = this.listeners.findIndex(entry => entry.type === type && entry.listener === listener)
    if (index >= 0) {
      this.listeners.splice(index, 1)
    }
  }

  dispatch(type: string, target: unknown) {
    for (const entry of this.listeners) {
      if (entry.type === type) {
        entry.listener({ target })
      }
    }
  }
}

describe('inline confirm state', () => {
  it('arms on the first press, confirms on the second press of the same action, and starts over for another action', () => {
    const armed = pressInlineConfirm(null, scopeKey, 'revert')
    expect(armed).toEqual({ state: { scopeKey, actionId: 'revert' }, confirms: false })
    expect(isInlineConfirmArmed(armed.state, scopeKey, 'revert')).toBe(true)
    expect(isInlineConfirmArmed(armed.state, otherScope, 'revert')).toBe(false)

    expect(pressInlineConfirm(armed.state, scopeKey, 'revert')).toEqual({ state: null, confirms: true })
    expect(pressInlineConfirm(armed.state, scopeKey, 'delete-branch')).toEqual({
      state: { scopeKey, actionId: 'delete-branch' },
      confirms: false,
    })
    expect(pressInlineConfirm(armed.state, otherScope, 'revert')).toEqual({
      state: { scopeKey: otherScope, actionId: 'revert' },
      confirms: false,
    })
  })

  it('keeps only the armed state of its own pull request, and disarms or expires it', () => {
    const state = { scopeKey, actionId: 'revert' }
    expect(inlineConfirmForScope(state, scopeKey)).toBe(state)
    expect(inlineConfirmForScope(state, otherScope)).toBeNull()
    expect(inlineConfirmForScope(null, scopeKey)).toBeNull()
    expect(disarmInlineConfirm(state)).toBeNull()
    expect(expireInlineConfirm(state, otherScope, 'revert')).toBe(state)
    expect(expireInlineConfirm(state, scopeKey, 'delete-branch')).toBe(state)
    expect(expireInlineConfirm(state, scopeKey, 'revert')).toBeNull()
  })

  it('waits three seconds and listens outside only while armed for this pull request', () => {
    expect(INLINE_CONFIRM_MILLIS).toBe(3000)
    const state = { scopeKey, actionId: 'revert' }
    expect(inlineConfirmForScope(state, otherScope)).toBeNull()
    expect(inlineConfirmSubscriptions(state, otherScope, { expired: () => 'expired', disarmed: () => 'disarmed' })).toEqual([])
    const subscriptions = inlineConfirmSubscriptions(state, scopeKey, { expired: () => 'expired', disarmed: () => 'disarmed' })
    expect(subscriptions.map(subscription => subscription.name)).toEqual([INLINE_CONFIRM_EXPIRED_SUBSCRIPTION, INLINE_CONFIRM_OUTSIDE_SUBSCRIPTION])
    expect(subscriptions.map(subscription => subscription.key)).toEqual([inlineConfirmExpiredKey(state), inlineConfirmOutsideKey(state)])
  })
})

describe('inline confirm outside press', () => {
  it.effect('disarms on a pointer press outside the armed element, not one inside it', () =>
    Effect.gen(function* () {
      const doc = new FakeDocument()
      vi.stubGlobal('document', doc)
      const state = { scopeKey, actionId: 'revert' }
      const subscriptions = inlineConfirmSubscriptions(state, scopeKey, { expired: () => 'expired', disarmed: () => 'disarmed' })
      const outside = subscriptions.find(subscription => subscription.name === INLINE_CONFIRM_OUTSIDE_SUBSCRIPTION)
      expect(outside).toBeDefined()
      if (outside === undefined) {
        return
      }
      const insideNode = { inside: true }
      const outsideNode = { inside: false }
      doc.nodes = [{ contains: (target: unknown) => target === insideNode }]
      const listening = yield* outside.stream.pipe(Stream.take(1), Stream.runCollect, Effect.forkScoped({ startImmediately: true }))
      yield* Effect.yieldNow

      doc.dispatch('pointerdown', insideNode)
      yield* Effect.yieldNow
      expect(listening.pollUnsafe()).toBeUndefined()

      doc.dispatch('pointerdown', outsideNode)
      expect([...(yield* Fiber.join(listening))]).toEqual(['disarmed'])
    }),
  )

  it('hands the cleanup back so the document listener is removed', () => {
    const doc = new FakeDocument()
    const cleanup = listenForOutsidePointerPress(doc, () => undefined)
    expect(doc.listeners).toHaveLength(1)
    cleanup()
    expect(doc.listeners).toEqual([])
  })
})
