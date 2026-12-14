import { KernelClient } from '@notrecode/web-plugin/client'
import { Effect, Option, Stream } from 'effect'
import { prCockpitThreadsPullRequestBadges } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import type { ThreadPullRequestBadgesEvent } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import type { ThreadPullRequestBadge } from '../../../plugin/domain/current-pull-request.ts'

/**
 * Every thread's linked pull request badge, live: the one `prCockpit.threads.pullRequestBadges` stream every row badge,
 * thread panel and header of a page follows. Its input is always `{}` and it asks the page's connection to replay
 * (a snapshot, then changes), so the page holds one server stream however many rows it draws: a row that mounts late
 * first gets what the stream already sent. A different input per row would open one stream each.
 */
export const threadPullRequestBadgesFeed = Stream.unwrap(
  Effect.gen(function* () {
    const client = yield* KernelClient
    return client.stream(prCockpitThreadsPullRequestBadges, {}, { replay: true })
  }),
)

/** One thread's badge in a feed event: its entry of a snapshot (none: no badge), its change; nothing for another thread's change. */
export const threadBadgeIn = (event: ThreadPullRequestBadgesEvent, threadId: string): Option.Option<ThreadPullRequestBadge | null> => {
  if (event._tag === 'Snapshot') {
    return Option.some(event.badges.find(entry => entry.threadId === threadId)?.badge ?? null)
  }
  return event.threadId === threadId ? Option.some(event.badge) : Option.none()
}

/** One thread's badge, each time it may have changed: once from the snapshot, then on every change about that thread. */
export const threadBadgeUpdates = (threadId: string) =>
  threadPullRequestBadgesFeed.pipe(
    Stream.map(event => threadBadgeIn(event, threadId)),
    Stream.filter(Option.isSome),
    Stream.map(found => found.value),
  )
