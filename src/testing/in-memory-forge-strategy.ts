import { DateTime, Effect, Option, Schema } from 'effect'
import { preferredBranchPullRequest } from '../domain/branch-pull-request.ts'
import type { ForgeCapabilities } from '../domain/forge-capabilities.ts'
import type { ForgeRateLimit } from '../domain/forge-rate-limit.ts'
import { ForgeHost, repositoryKey } from '../domain/forge-repository.ts'
import type { RepositoryRef } from '../domain/forge-repository.ts'
import type { PullRequestAction, PullRequestActionResult } from '../domain/pull-request-action.ts'
import { makePullRequestChecks } from '../domain/pull-request-checks.ts'
import type { PullRequestCheck } from '../domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../domain/pull-request-detail.ts'
import { matchesPullRequestFilters } from '../domain/pull-request-filters.ts'
import { PullRequestTarget as PullRequestTargetSchema, pullRequestTargetKey, pullRequestTargetOf } from '../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../domain/pull-request-target.ts'
import type { PullRequestListEntry } from '../domain/pull-request.ts'
import { ForgePullRequestNotFound, ForgeRepositoryNotFound } from '../server/forge/forge-strategy.ts'
import type {
  BranchPullRequestAnswer,
  BranchPullRequestRequest,
  ForgeError,
  ForgeStrategy,
  PullRequestSearchPage,
  PullRequestSearchRequest,
} from '../server/forge/forge-strategy.ts'

/** What an in-memory forge holds: its pull requests (listed and in full), their checks, its forks, and how it misbehaves when a test asks it to. */
export interface InMemoryForgeOptions {
  /** `github.com` unless a test names another host. */
  readonly host?: string
  readonly forgeName?: string
  readonly capabilities?: ForgeCapabilities
  /** The viewer's login, or the failure every call reports (a forge that needs a sign-in). */
  readonly viewer: string | ForgeError
  /** Every pull request on the forge, with the viewer's involvement already set. */
  readonly pullRequests?: ReadonlyArray<PullRequestListEntry>
  readonly forkParents?: ReadonlyArray<{ readonly fork: RepositoryRef; readonly parent: RepositoryRef }>
  /** Repositories the forge does not show the viewer. */
  readonly hiddenRepositories?: ReadonlyArray<RepositoryRef>
  /** `false` for a forge that can filter nothing, so the caller's own filtering is what a test sees. Default true. */
  readonly appliesFilters?: boolean
  /** The rate limit every answer reports. */
  readonly rateLimit?: ForgeRateLimit
  /** Every pull request the forge answers in full (`pullRequestDetail`); any other is not found. */
  readonly details?: ReadonlyArray<PullRequestDetail>
  /** The checks on each detail's head commit, by its target; a detail with none listed has no check. */
  readonly checks?: ReadonlyArray<{ readonly pullRequest: PullRequestTarget; readonly checks: ReadonlyArray<PullRequestCheck> }>
}

/** One action the forge was asked to run, as it was asked. */
export interface InMemoryActionRun {
  readonly pullRequest: PullRequestTarget
  readonly action: PullRequestAction
}

/** An in-memory forge strategy, the reads and actions it was asked for, and ways to change a pull request between calls. */
export interface InMemoryForgeStrategy {
  readonly strategy: ForgeStrategy
  readonly searches: () => ReadonlyArray<PullRequestSearchRequest>
  /** Every pull request whose detail was read, in order. */
  readonly detailReads: () => ReadonlyArray<PullRequestTarget>
  /** Every pull request whose checks were read, in order. */
  readonly checksReads: () => ReadonlyArray<PullRequestTarget>
  /** Every branch lookup, in order. */
  readonly branchLookups: () => ReadonlyArray<BranchPullRequestRequest>
  /** Replaces a pull request's detail, as a push or a review on the forge would; later reads answer it. */
  readonly updateDetail: (detail: PullRequestDetail) => void
  /** Replaces the checks of a pull request's head commit, as CI finishing would. */
  readonly updateChecks: (pullRequest: PullRequestTarget, checks: ReadonlyArray<PullRequestCheck>) => void
  /** Every action the forge was asked to run, in order, whatever it answered. */
  readonly actionRuns: () => ReadonlyArray<InMemoryActionRun>
  /** Makes the next action answer this instead of running (a refusal, or a failure such as a lost answer), once. */
  readonly answerNextAction: (answer: PullRequestActionResult | ForgeError) => void
}

const decodeOffsetCursor = Schema.decodeOption(Schema.FiniteFromString)

/** A pull request's page on any in-memory forge: `https://<host>/owner/name/pull/42`, with anything after. */
const PULL_REQUEST_PATH = /^\/(?<owner>[^/]+)\/(?<name>[^/]+)\/pull\/(?<number>\d{1,9})(?:\/.*)?$/u
const decodeTarget = Schema.decodeUnknownOption(PullRequestTargetSchema)

/**
 * A forge strategy over in-memory pull requests, for tests of everything above the strategy (the list operation, the
 * thread links, the views). It knows no real forge: that it can stand in for GitHub is what shows the strategy interface
 * is forge-neutral. Searches answer the newest-updated first, `limit` at a time, with an offset as cursor. A branch's
 * pull requests are the details whose head is that branch, in a repository owned by the head repository's owner.
 *
 * Actions follow the details' facts as a forge would: marking ready needs the `ready` permission and clears the draft
 * flag; a merge needs the `merge` permission, the head the caller expects (else `HeadMoved`, the head a test moved with
 * `updateDetail`), an open pull request, no conflict, no blocking rule and an allowed method, and leaves the pull request
 * merged. An action already done answers `Done`, as `ForgeStrategy.runAction` requires.
 */
export const makeInMemoryForgeStrategy = (options: InMemoryForgeOptions): InMemoryForgeStrategy => {
  const host = ForgeHost.make(options.host ?? 'github.com')
  const searches: Array<PullRequestSearchRequest> = []
  const hidden = new Set((options.hiddenRepositories ?? []).map(repositoryKey))
  const viewer = typeof options.viewer === 'string' ? Effect.succeed({ login: options.viewer }) : Effect.fail(options.viewer)

  const listPullRequests = (request: PullRequestSearchRequest) =>
    Effect.gen(function* () {
      searches.push(request)
      yield* viewer
      const inScope = new Set(request.repositories.map(repositoryKey))
      const matching = (options.pullRequests ?? [])
        .filter(entry => inScope.has(repositoryKey(entry.repository)))
        .filter(entry => options.appliesFilters === false || matchesPullRequestFilters(entry, request.filters))
        .toSorted((left, right) => right.updatedAt.epochMilliseconds - left.updatedAt.epochMilliseconds)
      const offset = Option.getOrElse(Option.flatMap(request.after, decodeOffsetCursor), () => 0)
      const end = offset + request.limit
      const page: PullRequestSearchPage = {
        entries: matching.slice(offset, end),
        totalCount: matching.length,
        cursor: end < matching.length ? Option.some(String(end)) : Option.none(),
        rateLimit: Option.fromUndefinedOr(options.rateLimit),
      }
      return page
    })

  const forkParent = (repository: RepositoryRef) =>
    hidden.has(repositoryKey(repository))
      ? Effect.fail(new ForgeRepositoryNotFound({ repository, message: `In-memory forge shows no repository ${repositoryKey(repository)}` }))
      : Effect.succeed(Option.fromUndefinedOr(options.forkParents?.find(fork => repositoryKey(fork.fork) === repositoryKey(repository))?.parent))

  const details = new Map((options.details ?? []).map(detail => [pullRequestTargetKey(pullRequestTargetOf(detail)), detail]))
  const checks = new Map((options.checks ?? []).map(entry => [pullRequestTargetKey(entry.pullRequest), entry.checks]))
  const detailReads: Array<PullRequestTarget> = []
  const checksReads: Array<PullRequestTarget> = []

  /** The detail the forge holds for a pull request, after the viewer check every call makes. */
  const findDetail = (pullRequest: PullRequestTarget) =>
    Effect.flatMap(viewer, () => {
      const detail = details.get(pullRequestTargetKey(pullRequest))
      return detail === undefined
        ? Effect.fail(new ForgePullRequestNotFound({ pullRequest, message: `In-memory forge shows no pull request ${pullRequestTargetKey(pullRequest)}` }))
        : Effect.succeed(detail)
    })

  const pullRequestDetail = (pullRequest: PullRequestTarget) =>
    Effect.suspend(() => {
      detailReads.push(pullRequest)
      return findDetail(pullRequest)
    })

  const pullRequestChecks = (pullRequest: PullRequestTarget) =>
    Effect.suspend(() => {
      checksReads.push(pullRequest)
      return Effect.map(findDetail(pullRequest), detail => makePullRequestChecks(detail.headSha, checks.get(pullRequestTargetKey(pullRequest)) ?? []))
    })

  const branchLookups: Array<BranchPullRequestRequest> = []

  const pullRequestForBranch = (request: BranchPullRequestRequest) =>
    Effect.suspend(() => {
      branchLookups.push(request)
      return Effect.flatMap(viewer, () => {
        if (hidden.has(repositoryKey(request.repository))) {
          return Effect.fail(
            new ForgeRepositoryNotFound({
              repository: request.repository,
              message: `In-memory forge shows no repository ${repositoryKey(request.repository)}`,
            }),
          )
        }
        const candidates = [...details.values()].flatMap(detail =>
          repositoryKey(detail.repository) === repositoryKey(request.repository) &&
          detail.headBranch === request.headBranch &&
          detail.headRepositoryOwner?.toLowerCase() === request.headRepository.owner.toLowerCase()
            ? [{ entry: detail, closedAt: detail.closedAt ?? detail.mergedAt }]
            : [],
        )
        const answer: BranchPullRequestAnswer = { pullRequest: preferredBranchPullRequest(candidates), rateLimit: Option.fromUndefinedOr(options.rateLimit) }
        return Effect.succeed(answer)
      })
    })

  const pullRequestTargetFromUrl = (url: URL): Option.Option<PullRequestTarget> => {
    const groups = url.hostname.toLowerCase() === host ? PULL_REQUEST_PATH.exec(url.pathname)?.groups : undefined
    return groups === undefined ? Option.none() : decodeTarget({ host, repository: `${groups.owner}/${groups.name}`, number: Number(groups.number) })
  }

  const actionRuns: Array<InMemoryActionRun> = []
  let nextActionAnswer: PullRequestActionResult | ForgeError | undefined

  const done: PullRequestActionResult = { _tag: 'Done' }

  /** What the forge does to a pull request it holds for an action, and the detail it holds afterwards. */
  const applyAction = Effect.fnUntraced(function* (detail: PullRequestDetail, action: PullRequestAction) {
    const may = detail.merge.viewerPermissions
    if (action._tag === 'ready') {
      if (!detail.isDraft) {
        return done
      }
      if (!may.includes('ready')) {
        return { _tag: 'NotPermitted', message: 'In-memory forge: the viewer may not mark this pull request ready' } satisfies PullRequestActionResult
      }
      details.set(pullRequestTargetKey(pullRequestTargetOf(detail)), { ...detail, isDraft: false, merge: { ...detail.merge, status: 'clean' } })
      return done
    }
    if (detail.headSha !== action.expectedHeadSha) {
      return { _tag: 'HeadMoved', headSha: detail.headSha } satisfies PullRequestActionResult
    }
    if (detail.state === 'merged') {
      return done
    }
    const refusal = !may.includes('merge')
      ? 'In-memory forge: the viewer may not merge this pull request'
      : detail.state === 'closed'
        ? 'In-memory forge: the pull request is closed'
        : detail.mergeability === 'conflicting'
          ? 'In-memory forge: the branch conflicts with its base'
          : detail.merge.status === 'blocked'
            ? 'In-memory forge: the repository’s rules block this merge'
            : !detail.merge.allowedMergeMethods.includes(action.method)
              ? `In-memory forge: the repository does not allow ${action.method}`
              : null
    if (refusal !== null) {
      return may.includes('merge')
        ? ({ _tag: 'Blocked', message: refusal } satisfies PullRequestActionResult)
        : ({ _tag: 'NotPermitted', message: refusal } satisfies PullRequestActionResult)
    }
    const now = yield* DateTime.now
    details.set(pullRequestTargetKey(pullRequestTargetOf(detail)), { ...detail, state: 'merged', mergedAt: now, closedAt: now, updatedAt: now })
    return done
  })

  const runAction = (pullRequest: PullRequestTarget, action: PullRequestAction) =>
    Effect.suspend(() => {
      actionRuns.push({ pullRequest, action })
      const scripted = nextActionAnswer
      nextActionAnswer = undefined
      if (scripted !== undefined) {
        return scripted._tag === 'ForgeSignInRequired' || scripted._tag === 'ForgeRequestFailed' ? Effect.fail(scripted) : Effect.succeed(scripted)
      }
      return Effect.flatMap(findDetail(pullRequest), detail => applyAction(detail, action))
    })

  const strategy: ForgeStrategy = {
    host,
    forgeName: options.forgeName ?? 'In-memory forge',
    capabilities: options.capabilities ?? { actions: ['merge', 'ready'], mergeMethods: ['squash'] },
    viewer,
    forkParent,
    listPullRequests,
    pullRequestDetail,
    pullRequestChecks,
    pullRequestForBranch,
    pullRequestTargetFromUrl,
    runAction,
  }
  return {
    strategy,
    searches: () => [...searches],
    detailReads: () => [...detailReads],
    checksReads: () => [...checksReads],
    branchLookups: () => [...branchLookups],
    updateDetail: detail => {
      details.set(pullRequestTargetKey(pullRequestTargetOf(detail)), detail)
    },
    updateChecks: (pullRequest, next) => {
      checks.set(pullRequestTargetKey(pullRequest), next)
    },
    actionRuns: () => [...actionRuns],
    answerNextAction: answer => {
      nextActionAnswer = answer
    },
  }
}
