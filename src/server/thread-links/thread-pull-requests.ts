import { Context, DateTime, Effect, Layer, Option } from 'effect'
import type { PullRequestLinkedThreadsOutput } from '../../contracts/pull-request-linked-threads-contract.ts'
import { PrCockpitThreadLinksUnavailable } from '../../contracts/thread-pull-requests-contracts.ts'
import type {
  LinkThreadPullRequestInput,
  LinkThreadPullRequestOutput,
  ThreadPullRequestEntry,
  ThreadPullRequestsOutput,
  UnlinkThreadPullRequestInput,
  UnlinkThreadPullRequestOutput,
} from '../../contracts/thread-pull-requests-contracts.ts'
import { currentPullRequestOf, orderThreadPullRequestLinks } from '../../domain/current-pull-request.ts'
import type { ForgeSignIn } from '../../domain/forge-sign-in.ts'
import { parsePullRequestLinkText } from '../../domain/pull-request-link-text.ts'
import { pullRequestTargetOf } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import { snapshotOfPullRequestDetail } from '../../domain/thread-pull-request-link.ts'
import type { LinkedThread, ThreadId } from '../../domain/thread-pull-request-link.ts'
import { repositorySlug } from '../../domain/forge-repository.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import type { ForgeStrategy } from '../forge/forge-strategy.ts'
import { PullRequestDetails } from '../pull-requests/pull-request-details.ts'
import { Repositories } from '../repositories/repositories.ts'
import { ThreadDirectory } from '../threads/thread-directory.ts'
import type { LinkedThreadNotFound, ThreadsUnavailable } from '../threads/thread-directory.ts'
import { ThreadPullRequestBadges } from './thread-pull-request-badges.ts'
import { ThreadPullRequestLinkStore } from './thread-pull-request-link-store.ts'
import type { ThreadLinkStorageFailed } from './thread-pull-request-link-store.ts'

/**
 * A thread's linked pull requests, as the thread operations answer them: list them (`prCockpit.threads.pullRequests`),
 * link one from what the person typed (`.linkPullRequest`), unlink one (`.unlinkPullRequest`), and forget a deleted
 * thread's links; and the other way round, the threads linking one pull request (`prCockpit.pullRequests.linkedThreads`)
 * and their snapshots read again after an action on it. A link is made only once the pull request has been read from its forge, so it starts with a snapshot,
 * and every change is announced on the badge feed.
 */
export interface ThreadPullRequestsShape {
  readonly list: (threadId: ThreadId) => Effect.Effect<ThreadPullRequestsOutput, PrCockpitThreadLinksUnavailable, ThreadDirectory>
  readonly link: (input: LinkThreadPullRequestInput) => Effect.Effect<LinkThreadPullRequestOutput, PrCockpitThreadLinksUnavailable, ThreadDirectory>
  readonly unlink: (input: UnlinkThreadPullRequestInput) => Effect.Effect<UnlinkThreadPullRequestOutput, PrCockpitThreadLinksUnavailable>
  /**
   * The threads linking a pull request, with their titles, most recently linked first (`prCockpit.pullRequests.linkedThreads`):
   * dismissed links, archived threads and threads NOTREcode deleted are left out.
   */
  readonly linkedThreads: (pullRequest: PullRequestTarget) => Effect.Effect<PullRequestLinkedThreadsOutput, PrCockpitThreadLinksUnavailable, ThreadDirectory>
  /**
   * Reads a pull request again through the detail cache (fresh once an action forgot it) and saves the snapshot on every
   * thread linking it, announcing those threads on the badge feed; reads nothing when no thread links it.
   */
  readonly refreshLinkedSnapshots: (pullRequest: PullRequestTarget) => Effect.Effect<void, PrCockpitThreadLinksUnavailable>
  /** Forgets every link and dismissal of a thread NOTREcode deleted (`threads.purge`). */
  readonly forgetThread: (threadId: ThreadId) => Effect.Effect<void, PrCockpitThreadLinksUnavailable>
  /** Forgets the links of every linked thread the directory no longer has (a start's reconcile); answers the threads forgotten. */
  readonly forgetDeletedThreads: Effect.Effect<ReadonlyArray<ThreadId>, PrCockpitThreadLinksUnavailable, ThreadDirectory>
}

/** The thread operations of this plugin generation. */
export class ThreadPullRequests extends Context.Service<ThreadPullRequests, ThreadPullRequestsShape>()('pr-cockpit/server/thread-links/ThreadPullRequests') {}

/** A store or threads failure, as the operations' error. */
const unavailable = (error: ThreadLinkStorageFailed | ThreadsUnavailable) =>
  new PrCockpitThreadLinksUnavailable({
    message: error.message,
    hint:
      error._tag === 'ThreadsUnavailable'
        ? 'NOTREcode answers threads from its threads plugin: check it is enabled with `notre plugins list threads`.'
        : 'PR Cockpit keeps thread links in NOTREcode’s database: see `notre plugins history pr-cockpit`, then retry.',
  })

/** A pull request found on its forge, ready to be linked. */
interface FoundPullRequest {
  readonly _tag: 'Found'
  readonly detail: PullRequestDetail
  readonly fetchedAt: DateTime.Utc
}

/** The pull requests a bare number may name, on one forge. */
interface NumberCandidates {
  readonly _tag: 'Candidates'
  readonly strategy: ForgeStrategy
  readonly candidates: ReadonlyArray<PullRequestTarget>
}

/** Why no candidate could be linked, as the operation's outcome. */
type LinkRefusal = Exclude<LinkThreadPullRequestOutput, { readonly _tag: 'Linked' | 'AlreadyLinked' }>

const threadNotFound = (error: LinkedThreadNotFound) => ({ _tag: 'ThreadNotFound', message: `${error.message}: it may have been deleted.` }) as const

export const makeThreadPullRequests: Effect.Effect<
  ThreadPullRequestsShape,
  never,
  ThreadPullRequestLinkStore | ThreadPullRequestBadges | Repositories | ForgeRegistry | PullRequestDetails
> = Effect.gen(function* () {
  const store = yield* ThreadPullRequestLinkStore
  const badges = yield* ThreadPullRequestBadges
  const repositories = yield* Repositories
  const registry = yield* ForgeRegistry
  const details = yield* PullRequestDetails

  /** The forges of these hosts that need a sign-in, asked of each strategy once (each remembers its viewer). */
  const signInsFor = Effect.fnUntraced(function* (hosts: ReadonlyArray<PullRequestTarget['host']>) {
    const strategies = [...new Set(hosts)].flatMap(host => Option.toArray(registry.strategyFor(host)))
    const viewers = yield* Effect.forEach(strategies, strategy => Effect.result(strategy.viewer), { concurrency: 'unbounded' })
    return strategies.flatMap((strategy, index): ReadonlyArray<ForgeSignIn> => {
      const viewer = viewers[index]
      return viewer?._tag === 'Failure' && viewer.failure._tag === 'ForgeSignInRequired'
        ? [{ host: strategy.host, forgeName: strategy.forgeName, reason: viewer.failure.reason, message: viewer.failure.message, hint: viewer.failure.hint }]
        : []
    })
  })

  const list = Effect.fn('ThreadPullRequests.list')(function* (threadId: ThreadId) {
    const directory = yield* ThreadDirectory
    const thread = yield* Effect.result(directory.getThread(threadId))
    if (thread._tag === 'Failure') {
      if (thread.failure._tag === 'LinkedThreadNotFound') {
        return threadNotFound(thread.failure) satisfies ThreadPullRequestsOutput
      }
      return yield* thread.failure
    }
    const links = yield* store.listThreadLinks(threadId)
    const entries = orderThreadPullRequestLinks(links).map((link): ThreadPullRequestEntry => ({
      link,
      forge: Option.match(registry.strategyFor(link.pullRequest.host), {
        onNone: () => null,
        onSome: strategy => ({ forgeName: strategy.forgeName, capabilities: strategy.capabilities }),
      }),
    }))
    const current = currentPullRequestOf(links)
    const output: ThreadPullRequestsOutput = {
      _tag: 'Listed',
      threadId,
      entries,
      current: current === null ? null : { pullRequest: current.link.pullRequest, otherOpenCount: current.otherOpenCount },
      signIn: yield* signInsFor(links.map(link => link.pullRequest.host)),
    }
    return output
  }, Effect.mapError(unavailable))

  /**
   * Reads the candidates in order and takes the first the forge has: a number names one candidate in the repository and
   * one in its parent, and a fork's pull requests usually live in the parent. A sign-in or a forge failure stops at once.
   */
  const findFirst = Effect.fnUntraced(function* (strategy: ForgeStrategy, candidates: ReadonlyArray<PullRequestTarget>) {
    for (const candidate of candidates) {
      const answer = yield* details.detail(candidate)
      switch (answer._tag) {
        case 'Found': {
          const found: FoundPullRequest = { _tag: 'Found', detail: answer.detail, fetchedAt: answer.fetchedAt }
          return found
        }
        case 'NotFound':
          continue
        case 'SignInRequired':
          return {
            _tag: 'SignInRequired',
            host: answer.host,
            forgeName: answer.forgeName,
            reason: answer.reason,
            message: answer.message,
            hint: answer.hint,
          } satisfies LinkRefusal
        case 'UnsupportedHost':
          return { _tag: 'UnsupportedHost', host: answer.host, message: answer.message } satisfies LinkRefusal
        case 'ForgeRequestFailed':
          return { _tag: 'ForgeRequestFailed', host: answer.host, forgeName: answer.forgeName, message: answer.message } satisfies LinkRefusal
      }
    }
    const where = candidates.map(candidate => candidate.repository).join(' or ')
    const number = candidates[0]?.number
    return { _tag: 'PullRequestNotFound', message: `${strategy.forgeName} shows you no pull request #${number} in ${where}.` } satisfies LinkRefusal
  })

  /** The pull requests a bare number may name: in the thread project's repository, its parent first when it is a fork. */
  const candidatesForNumber = Effect.fnUntraced(function* (project: string | null, number: PullRequestTarget['number']) {
    if (project === null) {
      return {
        _tag: 'NoProjectRepository',
        message: `This thread has no project to read #${number} in: paste the pull request’s address instead.`,
      } satisfies LinkRefusal
    }
    const origin = yield* Effect.result(repositories.originOf(project))
    if (origin._tag === 'Failure') {
      return { _tag: 'NoProjectRepository', message: `${origin.failure.message}: paste the pull request’s address instead.` } satisfies LinkRefusal
    }
    const strategy = registry.strategyFor(origin.success.host)
    if (Option.isNone(strategy)) {
      return {
        _tag: 'NoProjectRepository',
        message: `This thread’s repository is on ${origin.success.host}, which PR Cockpit cannot read: paste a pull request’s address instead.`,
      } satisfies LinkRefusal
    }
    const parent = yield* Effect.result(strategy.value.forkParent(origin.success))
    const repositoriesToTry = parent._tag === 'Success' && Option.isSome(parent.success) ? [parent.success.value, origin.success] : [origin.success]
    const resolved: NumberCandidates = {
      _tag: 'Candidates',
      strategy: strategy.value,
      candidates: repositoriesToTry.map((repository): PullRequestTarget => ({ host: repository.host, repository: repositorySlug(repository), number })),
    }
    return resolved
  })

  const link = Effect.fn('ThreadPullRequests.link')(function* (input: LinkThreadPullRequestInput) {
    const directory = yield* ThreadDirectory
    const thread = yield* Effect.result(directory.getThread(input.threadId))
    if (thread._tag === 'Failure') {
      if (thread.failure._tag === 'LinkedThreadNotFound') {
        return threadNotFound(thread.failure) satisfies LinkThreadPullRequestOutput
      }
      return yield* thread.failure
    }
    const text = parsePullRequestLinkText(input.text)
    let strategy: ForgeStrategy
    let candidates: ReadonlyArray<PullRequestTarget>
    switch (text._tag) {
      case 'Invalid':
        return { _tag: 'InvalidText', message: text.message } satisfies LinkThreadPullRequestOutput
      case 'Url': {
        const found = registry.strategyFor(text.host)
        if (Option.isNone(found)) {
          const supported = registry
            .strategies()
            .map(each => each.host)
            .join(', ')
          return {
            _tag: 'UnsupportedHost',
            host: text.host,
            message: `PR Cockpit reads no forge on ${text.host}: link a pull request on ${supported}.`,
          } satisfies LinkThreadPullRequestOutput
        }
        const target = found.value.pullRequestTargetFromUrl(new URL(text.url))
        if (Option.isNone(target)) {
          return { _tag: 'InvalidText', message: `That address is not a pull request on ${found.value.forgeName}.` } satisfies LinkThreadPullRequestOutput
        }
        strategy = found.value
        candidates = [target.value]
        break
      }
      case 'Number': {
        const resolved = yield* candidatesForNumber(thread.success.project, text.number)
        if (resolved._tag !== 'Candidates') {
          return resolved
        }
        strategy = resolved.strategy
        candidates = resolved.candidates
        break
      }
    }
    const found = yield* findFirst(strategy, candidates)
    if (found._tag !== 'Found') {
      return found
    }
    const pullRequest = pullRequestTargetOf(found.detail)
    const outcome = yield* store.linkManually({ threadId: input.threadId, pullRequest, url: found.detail.url, linkedAt: yield* DateTime.now })
    const snapshot = snapshotOfPullRequestDetail(found.detail, found.fetchedAt)
    yield* badges.announceChanged([input.threadId, ...(yield* store.saveSnapshot(pullRequest, snapshot))])
    const link = { ...outcome.link, snapshot }
    return outcome._tag === 'AlreadyLinked'
      ? ({
          _tag: 'AlreadyLinked',
          link,
          message: `#${pullRequest.number} in ${pullRequest.repository} is already linked to this thread.`,
        } satisfies LinkThreadPullRequestOutput)
      : ({ _tag: 'Linked', link, revived: outcome._tag === 'Revived' } satisfies LinkThreadPullRequestOutput)
  }, Effect.mapError(unavailable))

  const unlink = Effect.fn('ThreadPullRequests.unlink')(function* (input: UnlinkThreadPullRequestInput) {
    const source = yield* store.unlink(input.threadId, input.pullRequest)
    if (Option.isNone(source)) {
      return {
        _tag: 'NotLinked',
        message: `#${input.pullRequest.number} in ${input.pullRequest.repository} is not linked to this thread.`,
      } satisfies UnlinkThreadPullRequestOutput
    }
    yield* badges.announceChanged([input.threadId])
    return { _tag: 'Unlinked', source: source.value } satisfies UnlinkThreadPullRequestOutput
  }, Effect.mapError(unavailable))

  const linkedThreads = Effect.fn('ThreadPullRequests.linkedThreads')(function* (pullRequest: PullRequestTarget) {
    const directory = yield* ThreadDirectory
    const links = yield* store.listPullRequestLinks(pullRequest)
    const threads = yield* Effect.forEach(
      links,
      link =>
        directory.getThread(link.threadId).pipe(
          Effect.map((thread): ReadonlyArray<LinkedThread> =>
            thread.archived ? [] : [{ threadId: link.threadId, title: thread.title, linkedAt: link.linkedAt }],
          ),
          Effect.catchTag('LinkedThreadNotFound', () => Effect.succeed<ReadonlyArray<LinkedThread>>([])),
        ),
      { concurrency: 4 },
    )
    const output: PullRequestLinkedThreadsOutput = { threads: threads.flat() }
    return output
  }, Effect.mapError(unavailable))

  const refreshLinkedSnapshots = Effect.fn('ThreadPullRequests.refreshLinkedSnapshots')(function* (pullRequest: PullRequestTarget) {
    if ((yield* store.listPullRequestLinks(pullRequest)).length === 0) {
      return
    }
    const answer = yield* details.detail(pullRequest)
    if (answer._tag !== 'Found') {
      return
    }
    yield* badges.announceChanged(yield* store.saveSnapshot(pullRequest, snapshotOfPullRequestDetail(answer.detail, answer.fetchedAt)))
  }, Effect.mapError(unavailable))

  const forgetThread = (threadId: ThreadId) =>
    Effect.flatMap(store.deleteThreadLinks(threadId), forgotten => (forgotten ? badges.announceChanged([threadId]) : Effect.void)).pipe(
      Effect.mapError(unavailable),
      Effect.withSpan('ThreadPullRequests.forgetThread'),
    )

  const forgetDeletedThreads = Effect.gen(function* () {
    const directory = yield* ThreadDirectory
    const linked = yield* store.linkedThreadIds
    const lookups = yield* Effect.forEach(linked, threadId => Effect.result(directory.getThread(threadId)), { concurrency: 4 })
    const deleted = linked.filter((_, index) => {
      const lookup = lookups[index]
      return lookup?._tag === 'Failure' && lookup.failure._tag === 'LinkedThreadNotFound'
    })
    yield* Effect.forEach(deleted, threadId => store.deleteThreadLinks(threadId), { discard: true })
    yield* badges.announceChanged(deleted)
    return deleted
  }).pipe(Effect.mapError(unavailable), Effect.withSpan('ThreadPullRequests.forgetDeletedThreads'))

  return ThreadPullRequests.of({ list, link, unlink, linkedThreads, refreshLinkedSnapshots, forgetThread, forgetDeletedThreads })
})

/** The thread operations, with the link store, the badge feed, the repositories, the forges and the pull request details still to provide. */
export const layerThreadPullRequests = Layer.effect(ThreadPullRequests, makeThreadPullRequests)
