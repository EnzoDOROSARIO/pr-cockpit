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
import type { PullRequestFile } from '../domain/pull-request-files.ts'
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
  RepositoryLookup,
} from '../server/forge/forge-strategy.ts'

export interface InMemoryForgeOptions {
  readonly host?: string
  readonly sshOnlyHosts?: ReadonlyArray<string>
  readonly forgeName?: string
  readonly capabilities?: ForgeCapabilities
  readonly viewer: string | ForgeError
  readonly pullRequests?: ReadonlyArray<PullRequestListEntry>
  readonly forkParents?: ReadonlyArray<{ readonly fork: RepositoryRef; readonly parent: RepositoryRef }>
  readonly hiddenRepositories?: ReadonlyArray<RepositoryRef>
  readonly appliesFilters?: boolean
  readonly rateLimit?: ForgeRateLimit
  readonly details?: ReadonlyArray<PullRequestDetail>
  readonly checks?: ReadonlyArray<{ readonly pullRequest: PullRequestTarget; readonly checks: ReadonlyArray<PullRequestCheck> }>
  readonly files?: ReadonlyArray<{ readonly pullRequest: PullRequestTarget; readonly files: ReadonlyArray<PullRequestFile> }>
}

export interface InMemoryActionRun {
  readonly pullRequest: PullRequestTarget
  readonly action: PullRequestAction
}

export interface InMemoryForgeStrategy {
  readonly strategy: ForgeStrategy
  readonly searches: () => ReadonlyArray<PullRequestSearchRequest>
  readonly detailReads: () => ReadonlyArray<PullRequestTarget>
  readonly checksReads: () => ReadonlyArray<PullRequestTarget>
  readonly filesReads: () => ReadonlyArray<PullRequestTarget>
  readonly branchLookups: () => ReadonlyArray<BranchPullRequestRequest>
  readonly updateDetail: (detail: PullRequestDetail) => void
  readonly updateChecks: (pullRequest: PullRequestTarget, checks: ReadonlyArray<PullRequestCheck>) => void
  readonly actionRuns: () => ReadonlyArray<InMemoryActionRun>
  readonly answerNextAction: (answer: PullRequestActionResult | ForgeError) => void
}

const decodeOffsetCursor = Schema.decodeOption(Schema.FiniteFromString)

const PULL_REQUEST_PATH = /^\/(?<owner>[^/]+)\/(?<name>[^/]+)\/pull\/(?<number>\d{1,9})(?:\/.*)?$/u
const decodeTarget = Schema.decodeUnknownOption(PullRequestTargetSchema)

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

  const lookUpRepository = (repository: RepositoryRef): Effect.Effect<RepositoryLookup> =>
    Effect.succeed(
      hidden.has(repositoryKey(repository))
        ? { _tag: 'NotVisible', message: `In-memory forge shows no repository ${repositoryKey(repository)}` }
        : {
            _tag: 'Visible',
            forkParent: Option.fromUndefinedOr(options.forkParents?.find(fork => repositoryKey(fork.fork) === repositoryKey(repository))?.parent),
          },
    )

  const details = new Map((options.details ?? []).map(detail => [pullRequestTargetKey(pullRequestTargetOf(detail)), detail]))
  const checks = new Map((options.checks ?? []).map(entry => [pullRequestTargetKey(entry.pullRequest), entry.checks]))
  const files = new Map((options.files ?? []).map(entry => [pullRequestTargetKey(entry.pullRequest), entry.files]))
  const filesReads: Array<PullRequestTarget> = []
  const detailReads: Array<PullRequestTarget> = []
  const checksReads: Array<PullRequestTarget> = []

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

  const pullRequestFiles = (pullRequest: PullRequestTarget) =>
    Effect.suspend(() => {
      filesReads.push(pullRequest)
      return Effect.map(findDetail(pullRequest), () => ({ files: files.get(pullRequestTargetKey(pullRequest)) ?? [], truncated: false }))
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
    if (detail.state === 'closed') {
      return { _tag: 'Blocked', message: 'In-memory forge: the pull request is closed' } satisfies PullRequestActionResult
    }
    const refusal = !may.includes('merge')
      ? 'In-memory forge: the viewer may not merge this pull request'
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
    sshOnlyHosts: (options.sshOnlyHosts ?? []).map(sshHost => ForgeHost.make(sshHost)),
    forgeName: options.forgeName ?? 'In-memory forge',
    capabilities: options.capabilities ?? { actions: ['merge', 'ready'], mergeMethods: ['squash'] },
    viewer,
    lookUpRepository,
    listPullRequests,
    pullRequestDetail,
    pullRequestChecks,
    pullRequestFiles,
    pullRequestForBranch,
    pullRequestTargetFromUrl,
    runAction,
  }
  return {
    strategy,
    searches: () => [...searches],
    detailReads: () => [...detailReads],
    checksReads: () => [...checksReads],
    filesReads: () => [...filesReads],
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
