import { Subscription } from '@effect/ui'
import { Effect, Queue, Stream } from 'effect'

/** Whether the page shows: a hidden tab reads nothing on a schedule. */
const pageVisible = (): boolean => globalThis.document?.visibilityState !== 'hidden'

/**
 * A Subscription that sends `message()` every `everyMillis` while the page shows, for a panel to read an answer again on
 * a schedule. Keyed on `name` and `deps` (what is read, and how often), so a change of either starts the count again;
 * a tick that falls while the page is hidden is skipped, and the next window focus reads a stale answer instead.
 */
export const readAgainEvery = <Msg>(name: string, deps: Subscription.Deps, everyMillis: number, message: () => Msg) =>
  Subscription.make(name, deps, () =>
    Stream.callback<Msg>(queue =>
      Effect.acquireRelease(
        Effect.sync(() =>
          setInterval(() => {
            if (pageVisible()) {
              Queue.offerUnsafe(queue, message())
            }
          }, everyMillis),
        ),
        timer => Effect.sync(() => clearInterval(timer)),
      ),
    ),
  )
