import { Cache, Duration, Effect, Exit, Option, Schema } from 'effect'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import type { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import { preferredBranchPullRequest } from '../../domain/branch-pull-request.ts'
import type { PullRequestAction, PullRequestActionResult } from '../../domain/pull-request-action.ts'
import { ForgeHost, repositorySlug } from '../../domain/forge-repository.ts'
import type { RepositoryRef } from '../../domain/forge-repository.ts'
import { makePullRequestChecks } from '../../domain/pull-request-checks.ts'
import type { PullRequestCheck } from '../../domain/pull-request-checks.ts'
import { withinPatchLimit } from '../../domain/pull-request-files.ts'
import type { PullRequestFile, PullRequestFiles } from '../../domain/pull-request-files.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'
import { repositoryOfTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestListEntry } from '../../domain/pull-request.ts'
import { ForgePullRequestNotFound, ForgeRepositoryNotFound, ForgeRequestFailed, ForgeSignInRequired } from '../forge/forge-strategy.ts'
import type {
  BranchPullRequestAnswer,
  BranchPullRequestRequest,
  ForgeError,
  ForgeStrategy,
  PullRequestSearchPage,
  PullRequestSearchRequest,
  RepositoryLookup,
} from '../forge/forge-strategy.ts'
import {
  GITHUB_BRANCH_PULL_REQUESTS_QUERY,
  gitHubPullRequestTargetFromUrl,
  GitHubBranchPullRequestsData,
  toBranchPullRequests,
} from './github-branch-pull-request.ts'
import {
  GITHUB_MARK_PULL_REQUEST_READY_MUTATION,
  GITHUB_MERGE_PULL_REQUEST_MUTATION,
  GITHUB_PULL_REQUEST_ACTION_TARGET_QUERY,
  GitHubActionTargetData,
  gitHubActionRefusalOf,
  GitHubMarkReadyData,
  gitHubMergeMethods,
  GitHubMergeData,
  resultOfGitHubRefusal,
} from './github-pull-request-actions.ts'
import { GITHUB_PULL_REQUEST_CHECKS_QUERY, GitHubPullRequestChecksData, toPullRequestChecksPage } from './github-pull-request-checks.ts'
import { GITHUB_PULL_REQUEST_DETAIL_QUERY, GitHubPullRequestDetailData, toPullRequestDetail } from './github-pull-request-detail.ts'
import {
  GITHUB_FILES_PAGE_LIMIT,
  GITHUB_FILES_PAGE_SIZE,
  gitHubPullRequestFilesPath,
  GitHubPullRequestFilesPage,
  toPullRequestFile,
} from './github-pull-request-files.ts'
import { GITHUB_PULL_REQUEST_SEARCH_QUERY, GitHubPullRequestSearchData, toPullRequestListEntry } from './github-pull-request-mapping.ts'
import type { GitHubGraphqlResponse, GitHubGraphqlVariables, GitHubPort, GitHubPortError } from './github-port.ts'
import { batchRepositoriesForGitHubSearch, gitHubSearchQueryFor } from './github-search-query.ts'

const gitHubCapabilities: ForgeCapabilities = { actions: ['merge', 'ready', 'close', 'reopen'], mergeMethods: ['merge', 'squash', 'rebase'] }

/**
 * Search results per page. GitHub serves up to 100, but a full page of pull requests with their labels, review requests
 * and check rollup took ~6 s on a busy repository (measured 2026-12-13), close to GitHub's 10 s GraphQL timeout (a 502).
 */
const GITHUB_SEARCH_PAGE_SIZE = 50

/** GitHub.com's SSH server on port 443, for networks that block port 22. It serves no API. */
const GITHUB_SSH_OVER_HTTPS_PORT_HOST = ForgeHost.make('ssh.github.com')

const isGitHubTimeout = (error: GitHubPortError): boolean =>
  error._tag === 'GitHubRequestFailed' && error.status !== null && error.status >= 502 && error.status <= 504

const GITHUB_FORK_PARENT_QUERY = `query PrCockpitForkParent($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { isFork parent { name owner { login } } }
}`

const GitHubForkParentData = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({ isFork: Schema.Boolean, parent: Schema.NullOr(Schema.Struct({ name: Schema.String, owner: Schema.Struct({ login: Schema.String }) })) }),
  ),
})

const GitHubSearchCursor = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ repositories: Schema.Array(Schema.String), after: Schema.NullOr(Schema.String) })),
)

const GITHUB_CHECKS_PAGE_LIMIT = 10

const decodeSearchData = Schema.decodeUnknownEffect(GitHubPullRequestSearchData)
const decodeDetailData = Schema.decodeUnknownEffect(GitHubPullRequestDetailData)
const decodeChecksData = Schema.decodeUnknownEffect(GitHubPullRequestChecksData)
const decodeFilesPage = Schema.decodeUnknownEffect(GitHubPullRequestFilesPage)
const decodeForkParentData = Schema.decodeUnknownEffect(GitHubForkParentData)
const decodeBranchData = Schema.decodeUnknownEffect(GitHubBranchPullRequestsData)
const decodeActionTargetData = Schema.decodeUnknownEffect(GitHubActionTargetData)
const decodeMarkReadyData = Schema.decodeUnknownOption(GitHubMarkReadyData)
const decodeMergeData = Schema.decodeUnknownOption(GitHubMergeData)
const decodeSearchCursor = Schema.decodeEffect(GitHubSearchCursor)
const encodeSearchCursor = Schema.encodeEffect(GitHubSearchCursor)

interface PendingSearch {
  readonly repositories: ReadonlyArray<RepositoryRef>
  readonly after: string | null
}

export const makeGitHubStrategy = Effect.fnUntraced(function* (port: GitHubPort) {
  const { host } = port

  const signInHint = `Run \`gh auth login --hostname ${host}\`.`
  const toForgeError = (error: GitHubPortError): ForgeError =>
    error._tag === 'GitHubAuthUnavailable'
      ? new ForgeSignInRequired({
          host,
          reason: error.reason,
          message: error.message,
          hint: error.reason === 'cli-missing' ? `Install the GitHub CLI (https://cli.github.com), then run \`gh auth login --hostname ${host}\`.` : signInHint,
        })
      : new ForgeRequestFailed({ host, message: error.message })

  const [viewerLogin] = yield* Effect.cachedInvalidateWithTTL(Effect.mapError(port.viewerLogin, toForgeError), exit =>
    Exit.isSuccess(exit) ? Duration.minutes(10) : Duration.zero,
  )

  const lookUpRepositoryBySlug = Effect.fnUntraced(function* (slug: string): Effect.fn.Return<RepositoryLookup, ForgeError> {
    const [owner = '', name = ''] = slug.split('/')
    const response = yield* Effect.mapError(port.graphql(GITHUB_FORK_PARENT_QUERY, { owner, name }), toForgeError)
    const data = yield* decodeForkParentData(response.data).pipe(
      Effect.mapError(() => new ForgeRequestFailed({ host, message: `GitHub repository answer unreadable: ${response.errors[0]?.message ?? slug}` })),
    )
    if (data.repository === null) {
      const notFound = response.errors.find(error => error.type === 'NOT_FOUND')
      if (notFound === undefined) {
        return yield* new ForgeRequestFailed({ host, message: `GitHub repository answer unreadable: ${response.errors[0]?.message ?? slug}` })
      }
      return { _tag: 'NotVisible', message: `GitHub shows no repository ${host}/${slug}: ${notFound.message}` }
    }
    const { parent } = data.repository
    return {
      _tag: 'Visible',
      forkParent:
        data.repository.isFork && parent !== null
          ? Option.some<RepositoryRef>({ host, owner: parent.owner.login, name: parent.name })
          : Option.none<RepositoryRef>(),
    }
  })

  const repositoryLookups = yield* Cache.makeWith(lookUpRepositoryBySlug, {
    capacity: 1000,
    timeToLive: exit => (Exit.isFailure(exit) ? Duration.zero : exit.value._tag === 'Visible' ? Duration.hours(1) : Duration.minutes(5)),
  })

  const runSearch = Effect.fnUntraced(function* (search: PendingSearch, wanted: number, filters: PullRequestFilters, login: string) {
    const searchQuery = gitHubSearchQueryFor(search.repositories, filters, login)
    const context = { host, viewerLogin: login, searchedReviewRequests: filters.involvement === 'reviewing' }
    const entries: Array<PullRequestListEntry> = []
    let after = search.after
    let rateLimit = Option.none<ForgeRateLimit>()
    for (;;) {
      const first = Math.min(GITHUB_SEARCH_PAGE_SIZE, wanted - entries.length)
      const response = yield* port
        .graphql(GITHUB_PULL_REQUEST_SEARCH_QUERY, { searchQuery, first, after })
        .pipe(Effect.retry({ times: 1, while: isGitHubTimeout }), Effect.mapError(toForgeError))
      rateLimit = Option.orElse(response.rateLimit, () => rateLimit)
      const data = yield* decodeSearchData(response.data).pipe(
        Effect.mapError(error => new ForgeRequestFailed({ host, message: `GitHub search answer unreadable: ${response.errors[0]?.message ?? error.message}` })),
      )
      const { issueCount } = data.search
      entries.push(...data.search.nodes.flatMap(node => (node === null ? [] : [toPullRequestListEntry(node, context)])))
      const { hasNextPage, endCursor } = data.search.pageInfo
      if (!hasNextPage || endCursor === null) {
        return { entries, issueCount, next: Option.none<PendingSearch>(), rateLimit }
      }
      after = endCursor
      if (entries.length >= wanted) {
        return { entries, issueCount, next: Option.some<PendingSearch>({ repositories: search.repositories, after }), rateLimit }
      }
    }
  })

  const pendingSearchesOf = Effect.fnUntraced(function* (request: PullRequestSearchRequest, login: string) {
    if (Option.isNone(request.after)) {
      return batchRepositoriesForGitHubSearch(request.repositories, request.filters, login).map((repositories): PendingSearch => ({
        repositories,
        after: null,
      }))
    }
    const cursor = yield* decodeSearchCursor(request.after.value).pipe(
      Effect.mapError(() => new ForgeRequestFailed({ host, message: 'GitHub page cursor unreadable: start the list again without a cursor' })),
    )
    return cursor.map((search): PendingSearch => ({
      repositories: search.repositories.map(slug => {
        const [owner = '', name = ''] = slug.split('/')
        return { host, owner, name }
      }),
      after: search.after,
    }))
  })

  const listPullRequests = Effect.fn('GitHubStrategy.listPullRequests')(function* (request: PullRequestSearchRequest) {
    const login = (yield* viewerLogin).trim()
    const pending = [...(yield* pendingSearchesOf(request, login))]
    const entries: Array<PullRequestListEntry> = []
    const remaining: Array<PendingSearch> = []
    let totalCount = 0
    let rateLimit = Option.none<ForgeRateLimit>()
    for (const search of pending) {
      if (entries.length >= request.limit) {
        remaining.push(search)
        continue
      }
      const result = yield* runSearch(search, request.limit - entries.length, request.filters, login)
      entries.push(...result.entries)
      totalCount += result.issueCount
      rateLimit = Option.orElse(result.rateLimit, () => rateLimit)
      remaining.push(...Option.toArray(result.next))
    }
    const cursor =
      remaining.length === 0
        ? Option.none<string>()
        : Option.some(
            yield* Effect.orDie(encodeSearchCursor(remaining.map(search => ({ repositories: search.repositories.map(repositorySlug), after: search.after })))),
          )
    const page: PullRequestSearchPage = { entries, totalCount, cursor, rateLimit }
    return page
  })

  const runReadQuery = (query: string, variables: GitHubGraphqlVariables) =>
    port.graphql(query, variables).pipe(Effect.retry({ times: 1, while: isGitHubTimeout }), Effect.mapError(toForgeError))

  const unreadableAnswer = (what: string, response: GitHubGraphqlResponse, reason: string) =>
    new ForgeRequestFailed({ host, message: `GitHub ${what} answer unreadable: ${response.errors[0]?.message ?? reason}` })

  const missingPullRequest = (pullRequest: PullRequestTarget, response: GitHubGraphqlResponse) => {
    const notFound = response.errors.find(error => error.type === 'NOT_FOUND')
    return notFound === undefined
      ? unreadableAnswer('pull request', response, `no pull request ${pullRequest.repository}#${pullRequest.number}`)
      : new ForgePullRequestNotFound({
          pullRequest,
          message: `GitHub shows no pull request ${host}/${pullRequest.repository}#${pullRequest.number}: ${notFound.message}`,
        })
  }

  const pullRequestDetail = Effect.fn('GitHubStrategy.pullRequestDetail')(function* (pullRequest: PullRequestTarget) {
    const login = (yield* viewerLogin).trim()
    const { owner, name } = repositoryOfTarget(pullRequest)
    const response = yield* runReadQuery(GITHUB_PULL_REQUEST_DETAIL_QUERY, { owner, name, number: pullRequest.number })
    const data = yield* decodeDetailData(response.data).pipe(Effect.mapError(error => unreadableAnswer('pull request', response, error.message)))
    const repository = data.repository
    if (repository === null || repository.pullRequest === null) {
      return yield* missingPullRequest(pullRequest, response)
    }
    return toPullRequestDetail(repository, repository.pullRequest, { host, viewerLogin: login, searchedReviewRequests: false })
  })

  const pullRequestChecks = Effect.fn('GitHubStrategy.pullRequestChecks')(function* (pullRequest: PullRequestTarget) {
    const { owner, name } = repositoryOfTarget(pullRequest)
    const checks: Array<PullRequestCheck> = []
    let headSha = ''
    let after: string | null = null
    for (let page = 0; page < GITHUB_CHECKS_PAGE_LIMIT; page += 1) {
      const response = yield* runReadQuery(GITHUB_PULL_REQUEST_CHECKS_QUERY, { owner, name, number: pullRequest.number, after })
      const data = yield* decodeChecksData(response.data).pipe(Effect.mapError(error => unreadableAnswer('checks', response, error.message)))
      const found = data.repository?.pullRequest ?? null
      if (found === null) {
        return yield* missingPullRequest(pullRequest, response)
      }
      const read = toPullRequestChecksPage(found)
      headSha = read.headSha
      checks.push(...read.checks)
      if (read.after === null) {
        break
      }
      after = read.after
    }
    return makePullRequestChecks(headSha, checks)
  })

  const pullRequestFiles = Effect.fn('GitHubStrategy.pullRequestFiles')(function* (pullRequest: PullRequestTarget) {
    const files: Array<PullRequestFile> = []
    let truncated = false
    for (let page = 1; page <= GITHUB_FILES_PAGE_LIMIT; page += 1) {
      const response = yield* port.rest({ method: 'GET', path: gitHubPullRequestFilesPath(pullRequest, page) }).pipe(
        Effect.retry({ times: 1, while: isGitHubTimeout }),
        Effect.mapError(error =>
          error._tag === 'GitHubRequestFailed' && error.status === 404
            ? new ForgePullRequestNotFound({ pullRequest, message: `GitHub shows no pull request ${host}/${pullRequest.repository}#${pullRequest.number}` })
            : toForgeError(error),
        ),
      )
      const read = yield* decodeFilesPage(response.body).pipe(
        Effect.mapError(error => new ForgeRequestFailed({ host, message: `GitHub changed files answer unreadable: ${error.message}` })),
      )
      files.push(...read.map(toPullRequestFile))
      truncated = read.length === GITHUB_FILES_PAGE_SIZE
      if (!truncated) {
        break
      }
    }
    const found: PullRequestFiles = { files: withinPatchLimit(files), truncated }
    return found
  })

  const pullRequestForBranch = Effect.fn('GitHubStrategy.pullRequestForBranch')(function* (request: BranchPullRequestRequest) {
    const login = (yield* viewerLogin).trim()
    const { owner, name } = request.repository
    const response = yield* runReadQuery(GITHUB_BRANCH_PULL_REQUESTS_QUERY, { owner, name, headRefName: request.headBranch })
    const data = yield* decodeBranchData(response.data).pipe(Effect.mapError(error => unreadableAnswer('branch pull requests', response, error.message)))
    if (data.repository === null) {
      const notFound = response.errors.find(error => error.type === 'NOT_FOUND')
      const slug = repositorySlug(request.repository)
      return yield* notFound === undefined
        ? unreadableAnswer('branch pull requests', response, `no repository ${slug}`)
        : new ForgeRepositoryNotFound({ repository: request.repository, message: `GitHub shows no repository ${host}/${slug}: ${notFound.message}` })
    }
    const candidates = toBranchPullRequests(data.repository.pullRequests.nodes, request.headRepository, {
      host,
      viewerLogin: login,
      searchedReviewRequests: false,
    })
    const answer: BranchPullRequestAnswer = { pullRequest: preferredBranchPullRequest(candidates), rateLimit: response.rateLimit }
    return answer
  })

  const readActionTarget = Effect.fnUntraced(function* (pullRequest: PullRequestTarget) {
    const { owner, name } = repositoryOfTarget(pullRequest)
    const response = yield* runReadQuery(GITHUB_PULL_REQUEST_ACTION_TARGET_QUERY, { owner, name, number: pullRequest.number })
    const data = yield* decodeActionTargetData(response.data).pipe(Effect.mapError(error => unreadableAnswer('pull request', response, error.message)))
    const found = data.repository?.pullRequest ?? null
    return found === null ? yield* missingPullRequest(pullRequest, response) : found
  })

  const runMutation = Effect.fnUntraced(function* (
    pullRequest: PullRequestTarget,
    what: { readonly name: string; readonly lost: string },
    mutation: string,
    variables: GitHubGraphqlVariables,
    accepted: (data: unknown) => boolean,
  ) {
    const response = yield* port.graphql(mutation, variables).pipe(
      Effect.mapError(error =>
        error._tag === 'GitHubRequestFailed' && (error.status === null || error.status >= 500)
          ? new ForgeRequestFailed({
              host,
              message: `GitHub did not confirm ${what.lost} ${pullRequest.repository}#${pullRequest.number}, which may have happened: ${error.message}. Read the pull request again before you retry.`,
            })
          : toForgeError(error),
      ),
    )
    if (accepted(response.data)) {
      return { _tag: 'Accepted' } as const
    }
    const refusal = gitHubActionRefusalOf(response.errors)
    if (refusal === null) {
      return yield* new ForgeRequestFailed({ host, message: `GitHub ${what.name} answer unreadable: neither done nor refused` })
    }
    if (refusal._tag === 'NotFound') {
      return yield* new ForgePullRequestNotFound({
        pullRequest,
        message: `GitHub shows no pull request ${host}/${pullRequest.repository}#${pullRequest.number}: ${refusal.message}`,
      })
    }
    return refusal
  })

  const markReady = Effect.fnUntraced(function* (pullRequest: PullRequestTarget) {
    const found = yield* readActionTarget(pullRequest)
    if (!found.isDraft) {
      return { _tag: 'Done' } satisfies PullRequestActionResult
    }
    const outcome = yield* runMutation(
      pullRequest,
      { name: 'mark ready', lost: 'marking ready' },
      GITHUB_MARK_PULL_REQUEST_READY_MUTATION,
      { pullRequestId: found.id },
      data => Option.exists(decodeMarkReadyData(data), answer => answer.markPullRequestReadyForReview !== null),
    )
    return outcome._tag === 'Accepted' ? ({ _tag: 'Done' } satisfies PullRequestActionResult) : resultOfGitHubRefusal(outcome)
  })

  const merge = Effect.fnUntraced(function* (pullRequest: PullRequestTarget, action: Extract<PullRequestAction, { readonly _tag: 'merge' }>) {
    const found = yield* readActionTarget(pullRequest)
    if (found.headRefOid !== action.expectedHeadSha) {
      return { _tag: 'HeadMoved', headSha: found.headRefOid } satisfies PullRequestActionResult
    }
    if (found.state === 'MERGED') {
      return { _tag: 'Done' } satisfies PullRequestActionResult
    }
    if (found.state === 'CLOSED') {
      return {
        _tag: 'Blocked',
        message: `${pullRequest.repository}#${pullRequest.number} is closed: reopen it before merging.`,
      } satisfies PullRequestActionResult
    }
    const outcome = yield* runMutation(
      pullRequest,
      { name: 'merge', lost: 'the merge of' },
      GITHUB_MERGE_PULL_REQUEST_MUTATION,
      { pullRequestId: found.id, expectedHeadOid: action.expectedHeadSha, mergeMethod: gitHubMergeMethods[action.method] },
      data => Option.exists(decodeMergeData(data), answer => answer.mergePullRequest !== null),
    )
    if (outcome._tag === 'Accepted') {
      return { _tag: 'Done' } satisfies PullRequestActionResult
    }
    if (outcome._tag === 'Forbidden') {
      return resultOfGitHubRefusal(outcome)
    }
    // GitHub's reason for a moved head is only words.
    const after = yield* readActionTarget(pullRequest)
    return after.headRefOid === action.expectedHeadSha
      ? resultOfGitHubRefusal(outcome)
      : ({ _tag: 'HeadMoved', headSha: after.headRefOid } satisfies PullRequestActionResult)
  })

  const runAction = Effect.fn('GitHubStrategy.runAction')(function* (pullRequest: PullRequestTarget, action: PullRequestAction) {
    const result: PullRequestActionResult = action._tag === 'merge' ? yield* merge(pullRequest, action) : yield* markReady(pullRequest)
    return result
  })

  const strategy: ForgeStrategy = {
    host,
    sshHosts: host === 'github.com' ? [GITHUB_SSH_OVER_HTTPS_PORT_HOST] : [],
    forgeName: 'GitHub',
    capabilities: gitHubCapabilities,
    viewer: Effect.map(viewerLogin, login => ({ login })),
    lookUpRepository: repository => Cache.get(repositoryLookups, repositorySlug(repository)),
    listPullRequests,
    pullRequestDetail,
    pullRequestChecks,
    pullRequestFiles,
    pullRequestForBranch,
    pullRequestTargetFromUrl: url => gitHubPullRequestTargetFromUrl(host, url),
    runAction,
  }
  return strategy
})
