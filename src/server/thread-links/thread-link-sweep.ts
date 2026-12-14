import { Clock, Context, DateTime, Effect, FiberHandle, Layer, Option, Ref, Schedule, Semaphore, Stream } from 'effect'
import { PrCockpitThreadLinksUnavailable } from '../../contracts/thread-pull-requests-contracts.ts'
import type { ThreadPullRequestBadgesEvent } from '../../contracts/thread-pull-requests-contracts.ts'
import { closedBeforeThreadStarted, preferredBranchPullRequest } from '../../domain/branch-pull-request.ts'
import type { BranchPullRequest } from '../../domain/branch-pull-request.ts'
import { pullRequestTargetKey, pullRequestTargetOf } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { snapshotOfPullRequestDetail } from '../../domain/thread-pull-request-link.ts'
import type { PullRequestSnapshot, ThreadId, ThreadPullRequestLink } from '../../domain/thread-pull-request-link.ts'
import { ForgeRateLimits } from '../forge/forge-rate-limits.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import { PullRequestDetails } from '../pull-requests/pull-request-details.ts'
import { Repositories } from '../repositories/repositories.ts'
import { ThreadDirectory } from '../threads/thread-directory.ts'
import type { ThreadSummary } from '../threads/thread-directory.ts'
import { dueSweepWork } from './thread-link-sweep-schedule.ts'
import { ThreadPullRequestBadges } from './thread-pull-request-badges.ts'
import { ThreadPullRequestLinkStore } from './thread-pull-request-link-store.ts'

/**
 * The thread link sweep: one fiber that keeps linked pull requests fresh and finds pull requests from thread branches,
 * running only while at least one client follows the badge feed (`whileFollowed`), stopped when the last one leaves.
 *
 * Every 30 seconds it asks the schedule (thread-link-sweep-schedule.ts) what is due and does it:
 *
 * - **Fresh reads** of linked pull requests, through the pull request detail cache (`PullRequestDetails.detail`), as
 *   background reads: a forge under 10% of its rate limit is skipped (`ForgeRateLimits`). A read that finds new facts
 *   saves them on every thread linking that pull request and announces those threads on the badge feed.
 * - **Branch lookups** of unarchived threads with a project: the thread workspace's branch (`workspaces.changes`; a
 *   thread with no workspace is skipped), the project's `origin`, and the forge's pull request for that branch, in the
 *   origin and, when it is a fork, its parent (`ForgeStrategy.pullRequestForBranch`). A pull request closed before the
 *   thread was created is skipped; a new one is linked as a `branch` link and read at once. A thread that already has
 *   an open link on its branch is not looked up.
 */
export interface ThreadLinkSweepShape {
  /** The stream, with the sweep running while it (or any other stream passed here) is followed. */
  readonly whileFollowed: <A, E, R>(stream: Stream.Stream<A, E, R>) => Stream.Stream<A, E, R>
  /** The badge feed as `prCockpit.threads.pullRequestBadges` serves it: the sweep runs while anyone follows it. */
  readonly followedBadgeFeed: Stream.Stream<ThreadPullRequestBadgesEvent, PrCockpitThreadLinksUnavailable>
  /** One pass now, whatever is followed. */
  readonly runPass: Effect.Effect<void>
}

/** The thread link sweep of this plugin generation; its fiber lives in the generation's scope. */
export class ThreadLinkSweep extends Context.Service<ThreadLinkSweep, ThreadLinkSweepShape>()('pr-cockpit/server/thread-links/ThreadLinkSweep') {}

/** How often the sweep asks the schedule what is due: the 1-minute cadences land within 30 seconds of their time. */
const SWEEP_TICK = '30 seconds'

/** How many forge reads (fresh reads or branch lookups) the sweep runs at once. */
const SWEEP_CONCURRENCY = 4

/** What a snapshot shows besides when it was read: a fresh read that changes none of it announces nothing. */
const shownFactsOf = (snapshot: PullRequestSnapshot | null): string => (snapshot === null ? '' : JSON.stringify({ ...snapshot, syncedAt: null }))

export const makeThreadLinkSweep = Effect.gen(function* () {
  const store = yield* ThreadPullRequestLinkStore
  const badges = yield* ThreadPullRequestBadges
  const directory = yield* ThreadDirectory
  const repositories = yield* Repositories
  const registry = yield* ForgeRegistry
  const details = yield* PullRequestDetails
  const rateLimits = yield* ForgeRateLimits
  /** When each thread's branch was last looked up (epoch milliseconds); forgotten with the generation. */
  const lastBranchLookups = yield* Ref.make<ReadonlyMap<ThreadId, number>>(new Map())

  /** Reads a pull request again (from the cache when it is fresh) and saves what changed; answers the threads to announce. */
  const refreshSnapshot = Effect.fnUntraced(function* (pullRequest: PullRequestTarget, previous: PullRequestSnapshot | null) {
    if (!(yield* rateLimits.allowsBackgroundRead(pullRequest.host))) {
      return []
    }
    const answer = yield* details.detail(pullRequest)
    if (answer._tag !== 'Found') {
      return []
    }
    const snapshot = snapshotOfPullRequestDetail(answer.detail, answer.fetchedAt)
    const touched = yield* store.saveSnapshot(pullRequest, snapshot)
    return shownFactsOf(previous) === shownFactsOf(snapshot) ? [] : touched
  })

  /** The pull request for a thread's branch, asked of its origin and, when the origin is a fork, of its parent too. */
  const findBranchPullRequest = Effect.fnUntraced(function* (thread: ThreadSummary, project: string, branch: string) {
    const origin = yield* Effect.option(repositories.originOf(project))
    if (Option.isNone(origin)) {
      return null
    }
    const strategy = registry.strategyFor(origin.value.host)
    if (Option.isNone(strategy) || !(yield* rateLimits.allowsBackgroundRead(origin.value.host))) {
      return null
    }
    const parent = Option.flatten(yield* Effect.option(strategy.value.forkParent(origin.value)))
    const lookIn = [origin.value, ...Option.toArray(parent)]
    const answers = yield* Effect.forEach(lookIn, repository =>
      Effect.option(strategy.value.pullRequestForBranch({ repository, headRepository: origin.value, headBranch: branch })),
    )
    const candidates: Array<BranchPullRequest> = []
    for (const answer of answers) {
      if (Option.isSome(answer)) {
        yield* rateLimits.record(answer.value.rateLimit)
        candidates.push(...(answer.value.pullRequest === null ? [] : [answer.value.pullRequest]))
      }
    }
    const preferred = preferredBranchPullRequest(candidates)
    return preferred === null || closedBeforeThreadStarted(preferred, thread.createdAtMillis) ? null : preferred
  })

  /** Looks a thread's branch up, and links (and reads at once) a pull request it finds for the first time; answers the threads to announce. */
  const lookUpBranch = Effect.fnUntraced(function* (thread: ThreadSummary, links: ReadonlyArray<ThreadPullRequestLink>, nowMillis: number) {
    yield* Ref.update(lastBranchLookups, known => new Map([...known, [thread.id, nowMillis]]))
    const branch = yield* directory.workspaceBranch(thread.id)
    if (Option.isNone(branch) || thread.project === null) {
      return []
    }
    const onBranch = links.some(link => link.threadId === thread.id && link.snapshot?.state === 'open' && link.snapshot.headBranch === branch.value)
    if (onBranch) {
      return []
    }
    const found = yield* findBranchPullRequest(thread, thread.project, branch.value)
    if (found === null) {
      return []
    }
    const pullRequest = pullRequestTargetOf(found.entry)
    const created = yield* store.linkFromBranch({ threadId: thread.id, pullRequest, url: found.entry.url, linkedAt: DateTime.makeUnsafe(nowMillis) })
    return created ? [thread.id, ...(yield* refreshSnapshot(pullRequest, null))] : []
  })

  const runPass = Effect.gen(function* () {
    const nowMillis = yield* Clock.currentTimeMillis
    const links = yield* store.listAllLinks
    const threads = yield* directory.listUnarchivedThreads.pipe(
      Effect.tapError(error => Effect.logWarning('PR Cockpit thread link sweep: threads unreadable, no branch lookup this pass', error.message)),
      Effect.orElseSucceed((): ReadonlyArray<ThreadSummary> => []),
    )
    const work = dueSweepWork({ links, threads, lastBranchLookups: yield* Ref.get(lastBranchLookups), nowMillis })
    const previousSnapshots = new Map(links.map(link => [pullRequestTargetKey(link.pullRequest), link.snapshot]))
    const refreshed = yield* Effect.forEach(
      work.snapshotRefreshes,
      pullRequest =>
        refreshSnapshot(pullRequest, previousSnapshots.get(pullRequestTargetKey(pullRequest)) ?? null).pipe(
          Effect.tapError(error => Effect.logWarning('PR Cockpit thread link sweep: fresh read not saved', error.message)),
          Effect.orElseSucceed((): ReadonlyArray<ThreadId> => []),
        ),
      { concurrency: SWEEP_CONCURRENCY },
    )
    const threadsById = new Map(threads.map(thread => [thread.id, thread]))
    const looked = yield* Effect.forEach(
      work.branchLookups.flatMap(threadId => Option.toArray(Option.fromUndefinedOr(threadsById.get(threadId)))),
      thread =>
        lookUpBranch(thread, links, nowMillis).pipe(
          Effect.tapError(error => Effect.logWarning('PR Cockpit thread link sweep: branch lookup failed', error.message)),
          Effect.orElseSucceed((): ReadonlyArray<ThreadId> => []),
        ),
      { concurrency: SWEEP_CONCURRENCY },
    )
    yield* badges.announceChanged([...refreshed.flat(), ...looked.flat()])
  }).pipe(
    Effect.tapError(error => Effect.logWarning('PR Cockpit thread link sweep: pass skipped', error.message)),
    Effect.ignore,
    Effect.withSpan('ThreadLinkSweep.pass'),
  )

  const followers = yield* Ref.make(0)
  const followersLock = yield* Semaphore.make(1)
  const sweepFiber = yield* FiberHandle.make<void, never>()
  const sweepLoop = Effect.asVoid(Effect.repeat(runPass, Schedule.spaced(SWEEP_TICK)))

  const follow = followersLock.withPermits(1)(
    Effect.gen(function* () {
      if ((yield* Ref.getAndUpdate(followers, count => count + 1)) === 0) {
        yield* FiberHandle.run(sweepFiber, sweepLoop, { onlyIfMissing: true })
      }
    }),
  )
  const unfollow = followersLock.withPermits(1)(
    Effect.gen(function* () {
      if ((yield* Ref.updateAndGet(followers, count => count - 1)) === 0) {
        yield* FiberHandle.clear(sweepFiber)
      }
    }),
  )

  const whileFollowed = <A, E, R>(stream: Stream.Stream<A, E, R>) =>
    Stream.unwrap(
      Effect.as(
        Effect.acquireRelease(follow, () => unfollow),
        stream,
      ),
    )

  return ThreadLinkSweep.of({
    whileFollowed,
    followedBadgeFeed: whileFollowed(badges.feed).pipe(
      Stream.mapError(
        error => new PrCockpitThreadLinksUnavailable({ message: error.message, hint: 'See `notre plugins history pr-cockpit`, then reload the page.' }),
      ),
    ),
    runPass,
  })
})

/** The thread link sweep, with the store, the badge feed, a background thread directory, the repositories, the forges, the details and the rate limits to provide. */
export const layerThreadLinkSweep = Layer.effect(ThreadLinkSweep, makeThreadLinkSweep)
