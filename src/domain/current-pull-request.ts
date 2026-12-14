import { Schema } from 'effect'
import { PullRequestTarget } from './pull-request-target.ts'
import { ChecksState } from './pull-request.ts'
import type { ThreadPullRequestLink } from './thread-pull-request-link.ts'

/**
 * Which of a thread's linked pull requests is its current one, and the one state that sums them all up: the rules
 * behind the thread list's row badge, the thread header and the thread panel's order. Pure, so the server and the
 * views apply the same ones.
 */

/** What the rules read of a link: its pull request, when it was linked, and the last facts read about it. */
type LinkFacts = Pick<ThreadPullRequestLink, 'pullRequest' | 'linkedAt' | 'snapshot'>

/** A thread's current pull request, and how many of its other links are open too. */
export interface CurrentPullRequest<L extends LinkFacts> {
  readonly link: L
  readonly otherOpenCount: number
}

const isOpen = (link: LinkFacts): boolean => link.snapshot?.state === 'open'

/** When a link last changed as far as anyone knows: the pull request's last update, or when it was linked while nothing was read yet. */
const lastChangedMillis = (link: LinkFacts): number => (link.snapshot === null ? link.linkedAt.epochMilliseconds : link.snapshot.updatedAt.epochMilliseconds)

/** The links most recently changed first; links that tie keep their order. */
const byLastChangedDescending = <L extends LinkFacts>(links: ReadonlyArray<L>): ReadonlyArray<L> =>
  links.toSorted((left, right) => lastChangedMillis(right) - lastChangedMillis(left))

/**
 * A thread's current pull request: its one open link; the most recently updated open one when several are open (with
 * how many other open ones there are); the most recently updated of any state when none is open; nothing without links.
 * A link not read yet counts as not open, ordered by when it was linked.
 */
export const currentPullRequestOf = <L extends LinkFacts>(links: ReadonlyArray<L>): CurrentPullRequest<L> | null => {
  const open = byLastChangedDescending(links.filter(isOpen))
  const [newestOpen] = open
  if (newestOpen !== undefined) {
    return { link: newestOpen, otherOpenCount: open.length - 1 }
  }
  const [newest] = byLastChangedDescending(links)
  return newest === undefined ? null : { link: newest, otherOpenCount: 0 }
}

/**
 * One state for all of a thread's linked pull requests: `draft` when every open one is a draft, else `open` when any
 * is open, else `merged` when every one read is merged, else `closed`; `unknown` while none has been read.
 */
export const AggregatePullRequestState = Schema.Literals(['draft', 'open', 'merged', 'closed', 'unknown'])
export type AggregatePullRequestState = typeof AggregatePullRequestState.Type

/** The aggregate state of a thread's links (`AggregatePullRequestState`); nothing without links. */
export const aggregatePullRequestState = (links: ReadonlyArray<LinkFacts>): AggregatePullRequestState | null => {
  if (links.length === 0) {
    return null
  }
  const snapshots = links.flatMap(link => (link.snapshot === null ? [] : [link.snapshot]))
  if (snapshots.length === 0) {
    return 'unknown'
  }
  const open = snapshots.filter(snapshot => snapshot.state === 'open')
  if (open.length > 0) {
    return open.every(snapshot => snapshot.isDraft) ? 'draft' : 'open'
  }
  return snapshots.every(snapshot => snapshot.state === 'merged') ? 'merged' : 'closed'
}

/** What a thread's row badge and header show: its current pull request, the aggregate state, and the other open ones. */
export const ThreadPullRequestBadge = Schema.Struct({
  pullRequest: PullRequestTarget,
  /** The current pull request's title; `null` until it is read. */
  title: Schema.NullOr(Schema.String),
  state: AggregatePullRequestState,
  /** The current pull request is a draft. */
  isDraft: Schema.Boolean,
  /** The current pull request's checks rollup; `null` until it is read. */
  checksState: Schema.NullOr(ChecksState),
  /** How many other linked pull requests are open: the badge's `+N`. */
  otherOpenCount: Schema.Int,
})
export type ThreadPullRequestBadge = typeof ThreadPullRequestBadge.Type

/** A thread's badge from its live links (`ThreadPullRequestBadge`); nothing for a thread without links. */
export const threadPullRequestBadgeOf = (links: ReadonlyArray<LinkFacts>): ThreadPullRequestBadge | null => {
  const current = currentPullRequestOf(links)
  const state = aggregatePullRequestState(links)
  if (current === null || state === null) {
    return null
  }
  const { snapshot } = current.link
  return {
    pullRequest: current.link.pullRequest,
    title: snapshot?.title ?? null,
    state,
    isDraft: snapshot?.isDraft ?? false,
    checksState: snapshot?.checksState ?? null,
    otherOpenCount: current.otherOpenCount,
  }
}

/** A thread's links as its panel lists them: the current one first, then the other open ones, then the rest, each most recently updated first. */
export const orderThreadPullRequestLinks = <L extends LinkFacts>(links: ReadonlyArray<L>): ReadonlyArray<L> => {
  const current = currentPullRequestOf(links)?.link
  const rest = byLastChangedDescending(links.filter(link => link !== current))
  return [...(current === undefined ? [] : [current]), ...rest.filter(isOpen), ...rest.filter(link => !isOpen(link))]
}
