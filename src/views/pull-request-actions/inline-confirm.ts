import { Subscription } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

export const INLINE_CONFIRM_MILLIS = 3000
export const INLINE_CONFIRM_EXPIRED_SUBSCRIPTION = 'inline-confirm-expired'
export const INLINE_CONFIRM_OUTSIDE_SUBSCRIPTION = 'inline-confirm-outside'
export const INLINE_CONFIRM_ARMED_ATTRIBUTE = 'data-pr-inline-confirm-armed'

export const InlineConfirmState = Schema.Struct({
  scopeKey: Schema.String,
  actionId: Schema.String,
})
export type InlineConfirmState = typeof InlineConfirmState.Type

export const initialInlineConfirmState: InlineConfirmState | null = null

export const inlineConfirmForScope = (state: InlineConfirmState | null, scopeKey: string): InlineConfirmState | null =>
  state !== null && state.scopeKey === scopeKey ? state : null

export const isInlineConfirmArmed = (state: InlineConfirmState | null, scopeKey: string, actionId: string): boolean =>
  state !== null && state.scopeKey === scopeKey && state.actionId === actionId

export interface InlineConfirmPress {
  readonly state: InlineConfirmState | null
  readonly confirms: boolean
}

export const pressInlineConfirm = (state: InlineConfirmState | null, scopeKey: string, actionId: string): InlineConfirmPress =>
  isInlineConfirmArmed(state, scopeKey, actionId) ? { state: null, confirms: true } : { state: { scopeKey, actionId }, confirms: false }

export const disarmInlineConfirm = (_state: InlineConfirmState | null): InlineConfirmState | null => null

export const expireInlineConfirm = (state: InlineConfirmState | null, scopeKey: string, actionId: string): InlineConfirmState | null =>
  isInlineConfirmArmed(state, scopeKey, actionId) ? null : state

const afterDelay = <Msg>(millis: number, message: Msg) =>
  Stream.callback<Msg>(queue =>
    Effect.acquireRelease(
      Effect.sync(() => setTimeout(() => Queue.offerUnsafe(queue, message), millis)),
      timer => Effect.sync(() => clearTimeout(timer)),
    ),
  )

interface ContainsNode {
  contains(other: unknown): boolean
}

export interface PointerOutsideDocument {
  readonly querySelectorAll: (selector: string) => { item(index: number): ContainsNode | null }
  readonly addEventListener: (type: 'pointerdown', listener: (event: { readonly target?: unknown }) => void, capture: boolean) => void
  readonly removeEventListener: (type: 'pointerdown', listener: (event: { readonly target?: unknown }) => void, capture: boolean) => void
}

export const listenForOutsidePointerPress = (doc: PointerOutsideDocument, onOutside: () => void): (() => void) => {
  const onDown = (event: { readonly target?: unknown }) => {
    const armed = doc.querySelectorAll(`[${INLINE_CONFIRM_ARMED_ATTRIBUTE}]`).item(0)
    if (armed !== null && armed.contains(event.target)) {
      return
    }
    onOutside()
  }
  doc.addEventListener('pointerdown', onDown, true)
  return () => doc.removeEventListener('pointerdown', onDown, true)
}

export interface InlineConfirmMessageSink<Msg> {
  readonly expired: (state: InlineConfirmState) => Msg
  readonly disarmed: () => Msg
}

export const inlineConfirmSubscriptions = <Msg>(
  state: InlineConfirmState | null,
  scopeKey: string,
  messages: InlineConfirmMessageSink<Msg>,
): ReadonlyArray<Subscription.Subscription<Msg, never>> => {
  const active = inlineConfirmForScope(state, scopeKey)
  if (active === null) {
    return []
  }
  return [
    Subscription.make(INLINE_CONFIRM_EXPIRED_SUBSCRIPTION, [active.scopeKey, active.actionId], () =>
      afterDelay(INLINE_CONFIRM_MILLIS, messages.expired(active)),
    ),
    Subscription.make(INLINE_CONFIRM_OUTSIDE_SUBSCRIPTION, [active.scopeKey, active.actionId], () =>
      Stream.callback<Msg>(queue =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const doc: PointerOutsideDocument | undefined = globalThis.document
            return doc === undefined ? () => {} : listenForOutsidePointerPress(doc, () => Queue.offerUnsafe(queue, messages.disarmed()))
          }),
          cleanup => Effect.sync(cleanup),
        ),
      ),
    ),
  ]
}

export const inlineConfirmExpiredKey = (state: InlineConfirmState): string =>
  Subscription.keyOf(INLINE_CONFIRM_EXPIRED_SUBSCRIPTION, [state.scopeKey, state.actionId])

export const inlineConfirmOutsideKey = (state: InlineConfirmState): string =>
  Subscription.keyOf(INLINE_CONFIRM_OUTSIDE_SUBSCRIPTION, [state.scopeKey, state.actionId])
