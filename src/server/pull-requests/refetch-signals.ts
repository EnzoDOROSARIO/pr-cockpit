import { Context, Effect, Layer, PubSub, Stream } from 'effect'
import type { RefetchSignal } from '../../contracts/pull-request-refresh-contracts.ts'

/** Tells every open PR view to read the list again (`prCockpit.pullRequests.refetchSignals`). */
export interface RefetchSignalsShape {
  readonly publish: (signal: RefetchSignal) => Effect.Effect<void>
  /** Every signal published after the stream starts. */
  readonly signals: Stream.Stream<RefetchSignal>
}

/** The refetch signals of this plugin generation: the invalidate operation publishes, each subscription follows. */
export class RefetchSignals extends Context.Service<RefetchSignals, RefetchSignalsShape>()('pr-cockpit/server/pull-requests/RefetchSignals') {}

/** Refetch signals over an in-memory pub/sub: a follower sees what is published while it follows, nothing before. */
export const makeRefetchSignals: Effect.Effect<RefetchSignalsShape> = Effect.gen(function* () {
  const pubsub = yield* PubSub.unbounded<RefetchSignal>()
  return RefetchSignals.of({
    publish: signal => Effect.asVoid(PubSub.publish(pubsub, signal)),
    signals: Stream.fromPubSub(pubsub),
  })
})

export const layerRefetchSignals = Layer.effect(RefetchSignals, makeRefetchSignals)
