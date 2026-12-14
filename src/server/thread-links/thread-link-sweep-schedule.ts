import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestSnapshot, ThreadId, ThreadPullRequestLink } from '../../domain/thread-pull-request-link.ts'

/**
 * The thread link sweep's schedule, as pure functions of the clock: which linked pull requests are due a fresh read and
 * which threads are due a branch lookup at a given moment. The sweep fiber (thread-link-sweep.ts) asks it on every
 * tick and does what it says; all times are epoch milliseconds.
 *
 * - Linked pull requests: every minute while updated in the last 30 minutes, every 5 minutes otherwise; never again
 *   once merged; a closed one stops 24 hours after it closed. One never read is due at once.
 * - Branch lookups: every minute for a thread active (updated) in the last 24 hours, every 30 minutes otherwise; at
 *   once the first time. Only threads with a project are looked up; the caller passes unarchived threads only.
 */

const MINUTE_MILLIS = 60_000
const HOUR_MILLIS = 60 * MINUTE_MILLIS

/** How often an open pull request updated in the last 30 minutes is read again. */
const RECENT_PULL_REQUEST_REFRESH_MILLIS = MINUTE_MILLIS
/** How often a quieter open (or recently closed) pull request is read again. */
const QUIET_PULL_REQUEST_REFRESH_MILLIS = 5 * MINUTE_MILLIS
/** How recently a pull request was updated to be read every minute. */
const RECENT_PULL_REQUEST_WINDOW_MILLIS = 30 * MINUTE_MILLIS
/** How long a closed pull request is still read after it closed: someone may reopen it. */
const CLOSED_PULL_REQUEST_FOLLOW_MILLIS = 24 * HOUR_MILLIS

/** How often an active thread's branch is looked up. */
const ACTIVE_THREAD_LOOKUP_MILLIS = MINUTE_MILLIS
/** How often a quieter thread's branch is looked up. */
const QUIET_THREAD_LOOKUP_MILLIS = 30 * MINUTE_MILLIS
/** How recently a thread was updated to count as active. */
const ACTIVE_THREAD_WINDOW_MILLIS = 24 * HOUR_MILLIS

/** When a linked pull request is next due a fresh read (`nowMillis` when never read); `null` when it is never read again. */
export const nextSnapshotRefreshAtMillis = (snapshot: PullRequestSnapshot | null, nowMillis: number): number | null => {
  if (snapshot === null) {
    return nowMillis
  }
  if (snapshot.state === 'merged') {
    return null
  }
  if (
    snapshot.state === 'closed' &&
    (snapshot.closedAt?.epochMilliseconds ?? snapshot.updatedAt.epochMilliseconds) + CLOSED_PULL_REQUEST_FOLLOW_MILLIS <= nowMillis
  ) {
    return null
  }
  const recentlyUpdated = nowMillis - snapshot.updatedAt.epochMilliseconds < RECENT_PULL_REQUEST_WINDOW_MILLIS
  return snapshot.syncedAt.epochMilliseconds + (recentlyUpdated ? RECENT_PULL_REQUEST_REFRESH_MILLIS : QUIET_PULL_REQUEST_REFRESH_MILLIS)
}

/** When a thread's branch is next due a lookup: at once when never looked up (`lastLookupAtMillis` undefined). */
export const nextBranchLookupAtMillis = (thread: { readonly updatedAtMillis: number }, lastLookupAtMillis: number | undefined, nowMillis: number): number => {
  if (lastLookupAtMillis === undefined) {
    return nowMillis
  }
  const active = nowMillis - thread.updatedAtMillis < ACTIVE_THREAD_WINDOW_MILLIS
  return lastLookupAtMillis + (active ? ACTIVE_THREAD_LOOKUP_MILLIS : QUIET_THREAD_LOOKUP_MILLIS)
}

/** A thread as the schedule reads it: unarchived, with its project (`null` for none) and when it was last updated. */
export interface SweepThread {
  readonly id: ThreadId
  readonly project: string | null
  readonly updatedAtMillis: number
}

/** What the sweep has to do now. */
export interface DueSweepWork {
  /** Linked pull requests due a fresh read, each once however many threads link it. */
  readonly snapshotRefreshes: ReadonlyArray<PullRequestTarget>
  /** Threads due a branch lookup. */
  readonly branchLookups: ReadonlyArray<ThreadId>
}

/** Works out what is due at `nowMillis`: the linked pull requests to read again and the thread branches to look up. */
export const dueSweepWork = (input: {
  readonly links: ReadonlyArray<Pick<ThreadPullRequestLink, 'pullRequest' | 'snapshot'>>
  readonly threads: ReadonlyArray<SweepThread>
  /** When each thread's branch was last looked up; a thread missing here was never looked up. */
  readonly lastBranchLookups: ReadonlyMap<ThreadId, number>
  readonly nowMillis: number
}): DueSweepWork => {
  const due = new Map<string, PullRequestTarget>()
  for (const link of input.links) {
    const next = nextSnapshotRefreshAtMillis(link.snapshot, input.nowMillis)
    if (next !== null && next <= input.nowMillis) {
      due.set(pullRequestTargetKey(link.pullRequest), link.pullRequest)
    }
  }
  const branchLookups = input.threads
    .filter(thread => thread.project !== null && nextBranchLookupAtMillis(thread, input.lastBranchLookups.get(thread.id), input.nowMillis) <= input.nowMillis)
    .map(thread => thread.id)
  return { snapshotRefreshes: [...due.values()], branchLookups }
}
