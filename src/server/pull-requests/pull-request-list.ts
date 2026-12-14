import { Cache, Context, DateTime, Duration, Effect, Exit, Layer, Option } from 'effect'
import { PULL_REQUEST_LIST_LIMIT_DEFAULT } from '../../contracts/pull-request-list-contract.ts'
import type {
  PrCockpitProjectsUnavailable,
  PullRequestListCursor,
  PullRequestListInput,
  PullRequestListOutput,
  PullRequestListProblem,
} from '../../contracts/pull-request-list-contract.ts'
import type { RefetchSignal } from '../../contracts/pull-request-refresh-contracts.ts'
import type { ReviewRequestCountOutput } from '../../contracts/review-request-count-contract.ts'
import type { ForgeSignIn } from '../../domain/forge-sign-in.ts'
import { sortPullRequests } from '../../domain/merge-readiness.ts'
import { matchesPullRequestFilters } from '../../domain/pull-request-filters.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'
import type { PullRequestListEntry } from '../../domain/pull-request.ts'
import { ForgeRateLimits } from '../forge/forge-rate-limits.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import { ProjectDirectory } from '../projects/project-directory.ts'
import { Repositories } from '../repositories/repositories.ts'
import { RefetchSignals } from './refetch-signals.ts'
import { resolveRepositoryScope } from './repository-scope.ts'
import type { ForgeSearchScope } from './repository-scope.ts'

type ReadInitiator = 'user' | 'background'

const LIST_ANSWER_TIME_TO_LIVE = Duration.seconds(30)

interface PullRequestListRead extends PullRequestFilters {
  readonly project: string | null
  readonly limit: number
  readonly cursor: PullRequestListCursor | null
  readonly initiator: ReadInitiator
}

const toListRead = (input: PullRequestListInput, initiator: ReadInitiator): PullRequestListRead => ({
  state: input.state ?? 'open',
  involvement: input.involvement ?? 'all',
  draft: input.draft ?? 'any',
  review: input.review ?? 'any',
  checks: input.checks ?? 'any',
  search: (input.search ?? '').trim(),
  project: input.project ?? null,
  limit: input.limit ?? PULL_REQUEST_LIST_LIMIT_DEFAULT,
  cursor: input.cursor ?? null,
  initiator,
})

type ForgeReadOutcome =
  | { readonly _tag: 'Read'; readonly entries: ReadonlyArray<PullRequestListEntry>; readonly totalCount: number; readonly cursor: Option.Option<string> }
  | { readonly _tag: 'SignInRequired'; readonly signIn: ForgeSignIn }
  | { readonly _tag: 'Problem'; readonly problem: PullRequestListProblem }
  | { readonly _tag: 'Skipped'; readonly problem: Extract<PullRequestListProblem, { readonly _tag: 'RateLimited' }> }

interface PullRequestListAnswer {
  readonly output: PullRequestListOutput
  readonly skippedAForge: boolean
}

export interface PullRequestListShape {
  readonly list: (input: PullRequestListInput) => Effect.Effect<PullRequestListOutput, PrCockpitProjectsUnavailable, ProjectDirectory>
  readonly reviewRequestCount: Effect.Effect<ReviewRequestCountOutput, PrCockpitProjectsUnavailable, ProjectDirectory>
  readonly invalidate: Effect.Effect<{ readonly invalidatedAt: DateTime.Utc }>
  readonly forgetAnswers: Effect.Effect<void>
}

export class PullRequestList extends Context.Service<PullRequestList, PullRequestListShape>()('pr-cockpit/server/pull-requests/PullRequestList') {}

export const makePullRequestList: Effect.Effect<PullRequestListShape, never, Repositories | ForgeRegistry | RefetchSignals | ForgeRateLimits> = Effect.gen(
  function* () {
    const repositories = yield* Repositories
    const registry = yield* ForgeRegistry
    const refetchSignals = yield* RefetchSignals
    const rateLimits = yield* ForgeRateLimits

    const readForge = Effect.fnUntraced(function* (search: ForgeSearchScope, read: PullRequestListRead, filters: PullRequestFilters) {
      const { strategy } = search
      const known = yield* rateLimits.latest(strategy.host)
      if (read.initiator === 'background' && Option.isSome(known) && !(yield* rateLimits.allowsBackgroundRead(strategy.host))) {
        return {
          _tag: 'Skipped',
          problem: { _tag: 'RateLimited', host: strategy.host, forgeName: strategy.forgeName, resetAt: known.value.resetAt },
        } satisfies ForgeReadOutcome
      }
      const after = Option.fromUndefinedOr(read.cursor?.[strategy.host])
      const page = yield* Effect.result(strategy.listPullRequests({ repositories: search.repositories, filters, limit: read.limit, after }))
      if (page._tag === 'Failure') {
        const error = page.failure
        return error._tag === 'ForgeSignInRequired'
          ? ({
              _tag: 'SignInRequired',
              signIn: { host: error.host, forgeName: strategy.forgeName, reason: error.reason, message: error.message, hint: error.hint },
            } satisfies ForgeReadOutcome)
          : ({
              _tag: 'Problem',
              problem: { _tag: 'ForgeRequestFailed', host: error.host, forgeName: strategy.forgeName, message: error.message },
            } satisfies ForgeReadOutcome)
      }
      yield* rateLimits.record(page.success.rateLimit)
      return {
        _tag: 'Read',
        entries: page.success.entries.filter(entry => matchesPullRequestFilters(entry, filters)),
        totalCount: page.success.totalCount,
        cursor: page.success.cursor,
      } satisfies ForgeReadOutcome
    })

    const readList = Effect.fn('PullRequestList.read')(function* (read: PullRequestListRead) {
      const { initiator: _initiator, project, limit: _limit, cursor, ...filters } = read
      const projects = yield* (yield* ProjectDirectory).listProjects
      const scope = yield* resolveRepositoryScope(project === null ? projects : projects.filter(each => each.path === project), repositories, registry)
      const searches = cursor === null ? scope.searches : scope.searches.filter(search => Object.hasOwn(cursor, search.strategy.host))
      const outcomes = yield* Effect.forEach(searches, search => readForge(search, read, filters), { concurrency: 'unbounded' })

      const entries = outcomes.flatMap(outcome => (outcome._tag === 'Read' ? outcome.entries : []))
      const signIns = outcomes.flatMap(outcome => (outcome._tag === 'SignInRequired' ? [outcome.signIn] : []))
      const forgeProblems = outcomes.flatMap((outcome): ReadonlyArray<PullRequestListProblem> =>
        outcome._tag === 'Problem' || outcome._tag === 'Skipped'
          ? [outcome.problem]
          : outcome._tag === 'SignInRequired'
            ? [{ _tag: 'SignInRequired', ...outcome.signIn }]
            : [],
      )
      const skippedAForge = outcomes.some(outcome => outcome._tag === 'Skipped')
      const attempted = outcomes.filter(outcome => outcome._tag !== 'Skipped').length
      if (entries.length === 0 && signIns.length > 0 && signIns.length === attempted) {
        const answer: PullRequestListAnswer = { output: { _tag: 'SignInRequired', forges: signIns, problems: scope.problems }, skippedAForge }
        return answer
      }
      const nextCursor = Object.fromEntries(
        searches.flatMap((search, index) => {
          const outcome = outcomes[index]
          return outcome?._tag === 'Read' && Option.isSome(outcome.cursor) ? [[search.strategy.host, outcome.cursor.value]] : []
        }),
      )
      const output: PullRequestListOutput = {
        _tag: 'Listed',
        entries: sortPullRequests(entries, 'merge-readiness'),
        repositories: scope.repositories,
        problems: [...scope.problems, ...forgeProblems],
        totalCount: outcomes.reduce((total, outcome) => total + (outcome._tag === 'Read' ? outcome.totalCount : 0), 0),
        hasMore: Object.keys(nextCursor).length > 0,
        cursor: Object.keys(nextCursor).length > 0 ? nextCursor : null,
        rateLimits: yield* rateLimits.known,
        fetchedAt: yield* DateTime.now,
      }
      const answer: PullRequestListAnswer = { output, skippedAForge }
      return answer
    })

    const answers = yield* Cache.makeWith(readList, {
      capacity: 200,
      requireServicesAt: 'lookup',
      timeToLive: exit => (Exit.isSuccess(exit) && !exit.value.skippedAForge ? LIST_ANSWER_TIME_TO_LIVE : Duration.zero),
    })

    const readThroughCache = (input: PullRequestListInput, initiator: ReadInitiator) =>
      Effect.map(Cache.get(answers, toListRead(input, initiator)), answer => answer.output)

    const list = (input: PullRequestListInput) => readThroughCache(input, 'user')

    const listInBackground = (input: PullRequestListInput) =>
      Effect.gen(function* () {
        const shared = yield* Cache.getOption(answers, toListRead(input, 'user'))
        return Option.isSome(shared) ? shared.value.output : yield* readThroughCache(input, 'background')
      })

    const reviewRequestCount = Effect.gen(function* () {
      const output = yield* listInBackground({ state: 'open', involvement: 'reviewing' })
      const count: ReviewRequestCountOutput =
        output._tag === 'Listed'
          ? { count: output.totalCount, problems: output.problems }
          : { count: 0, problems: [...output.problems, ...output.forges.map(signIn => ({ _tag: 'SignInRequired', ...signIn }) as const)] }
      return count
    }).pipe(Effect.withSpan('PullRequestList.reviewRequestCount'))

    const forgetAnswers = Cache.invalidateAll(answers)

    const invalidate = Effect.gen(function* () {
      yield* forgetAnswers
      const invalidatedAt = yield* DateTime.now
      const signal: RefetchSignal = { reason: 'invalidated', at: invalidatedAt }
      yield* refetchSignals.publish(signal)
      return { invalidatedAt }
    }).pipe(Effect.withSpan('PullRequestList.invalidate'))

    return PullRequestList.of({ list, reviewRequestCount, invalidate, forgetAnswers })
  },
)

export const layerPullRequestList = Layer.effect(PullRequestList, makePullRequestList)
