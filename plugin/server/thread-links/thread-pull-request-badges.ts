import { Context, Effect, Layer, PubSub, Stream } from 'effect'
import type { ThreadPullRequestBadgesEvent } from '../../contracts/thread-pull-requests-contracts.ts'
import { threadPullRequestBadgeOf } from '../../domain/current-pull-request.ts'
import type { ThreadId, ThreadPullRequestLink } from '../../domain/thread-pull-request-link.ts'
import { ThreadPullRequestLinkStore } from './thread-pull-request-link-store.ts'
import type { ThreadLinkStorageFailed } from './thread-pull-request-link-store.ts'

/**
 * The thread badge feed (`prCockpit.threads.pullRequestBadges`): every thread's linked pull request badge, as a snapshot
 * then one change per thread whose links or their facts changed. Whoever writes the link store (a link, an unlink, a
 * fresh read, a deleted thread) announces the threads it touched; each follower reads those threads' links again and
 * hears their new badges.
 */
export interface ThreadPullRequestBadgesShape {
  /** Tells every follower these threads' links changed. */
  readonly announceChanged: (threadIds: ReadonlyArray<ThreadId>) => Effect.Effect<void>
  /** A snapshot of every thread with live links, then a change per announced thread. */
  readonly feed: Stream.Stream<ThreadPullRequestBadgesEvent, ThreadLinkStorageFailed>
}

/** The thread badge feed of this plugin generation. */
export class ThreadPullRequestBadges extends Context.Service<ThreadPullRequestBadges, ThreadPullRequestBadgesShape>()(
  'pr-cockpit/server/thread-links/ThreadPullRequestBadges',
) {}

/** Every thread's badge from all live links: threads without a badge are left out. */
const badgesOf = (links: ReadonlyArray<ThreadPullRequestLink>) => {
  const byThread = Map.groupBy(links, link => link.threadId)
  return [...byThread].flatMap(([threadId, threadLinks]) => {
    const badge = threadPullRequestBadgeOf(threadLinks)
    return badge === null ? [] : [{ threadId, badge }]
  })
}

/** The badge feed over the link store: a follower subscribes to the announcements before it reads the snapshot, so it misses no change. */
export const makeThreadPullRequestBadges: Effect.Effect<ThreadPullRequestBadgesShape, never, ThreadPullRequestLinkStore> = Effect.gen(function* () {
  const store = yield* ThreadPullRequestLinkStore
  const announcements = yield* PubSub.unbounded<ThreadId>()

  const changeOf = (threadId: ThreadId) =>
    Effect.map(store.listThreadLinks(threadId), (links): ThreadPullRequestBadgesEvent => ({
      _tag: 'Changed',
      threadId,
      badge: threadPullRequestBadgeOf(links),
    }))

  const feed = Stream.unwrap(
    Effect.gen(function* () {
      const subscription = yield* PubSub.subscribe(announcements)
      const snapshot: ThreadPullRequestBadgesEvent = { _tag: 'Snapshot', badges: badgesOf(yield* store.listAllLinks) }
      return Stream.concat(Stream.succeed(snapshot), Stream.fromSubscription(subscription).pipe(Stream.mapEffect(changeOf)))
    }),
  )

  return ThreadPullRequestBadges.of({
    announceChanged: threadIds => Effect.asVoid(PubSub.publishAll(announcements, new Set(threadIds))),
    feed,
  })
})

/** The thread badge feed, with `ThreadPullRequestLinkStore` still to provide. */
export const layerThreadPullRequestBadges = Layer.effect(ThreadPullRequestBadges, makeThreadPullRequestBadges)
