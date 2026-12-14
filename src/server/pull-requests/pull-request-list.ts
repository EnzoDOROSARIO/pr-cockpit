import { Cache, Context, DateTime, Duration, Effect, Exit, Layer, Option, Schema } from 'effect'
import { PULL_REQUEST_LIST_LIMIT_DEFAULT } from '../../contracts/pull-request-list-contract.ts'
import type {
  PrCockpitProjectsUnavailable,
  PullRequestListInput,
  PullRequestListOutput,
  PullRequestListProblem,
} from '../../contracts/pull-request-list-contract.ts'
import type { RefetchSignal } from '../../contracts/pull-request-refresh-contracts.ts'
import type { ReviewRequestCountOutput } from '../../contracts/review-request-count-contract.ts'
import type { ForgeSignIn } from '../../domain/forge-sign-in.ts'
import { sortPullRequests } from '../../domain/merge-readiness.ts'
import {
  ChecksFilter,
  DraftFilter,
  InvolvementFilter,
  matchesPullRequestFilters,
  PullRequestStateFilter,
  ReviewFilter,
} from '../../domain/pull-request-filters.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'
import type { PullRequestListEntry } from '../../domain/pull-request.ts'
import { ForgeRateLimits } from '../forge/forge-rate-limits.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import { ProjectDirectory } from '../projects/project-directory.ts'
import { Repositories } from '../repositories/repositories.ts'
import { RefetchSignals } from './refetch-signals.ts'
import { resolveRepositoryScope } from './repository-scope.ts'
import type { ForgeSearchScope } from './repository-scope.ts'

/** Who asked for a read: a person (`user`), or nobody, such as a badge refreshing itself (`background`). */
type ReadInitiator = 'user' | 'background'

/** How long one list answer is shared between callers. */
const LIST_ANSWER_TIME_TO_LIVE = Duration.seconds(30)

/**
 * One list read, normalized: every filter with its value, so two inputs that mean the same thing are the same cache
 * key. Encoded as JSON for the key; decoded again by the cache's lookup.
 */
const PullRequestListRead = Schema.Struct({
  state: PullRequestStateFilter,
  involvement: InvolvementFilter,
  draft: DraftFilter,
  review: ReviewFilter,
  checks: ChecksFilter,
  search: Schema.String,
  project: Schema.NullOr(Schema.String),
  limit: Schema.Int,
  cursor: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
  initiator: Schema.Literals(['user', 'background']),
})
type PullRequestListRead = typeof PullRequestListRead.Type
const PullRequestListReadKey = Schema.fromJsonString(PullRequestListRead)
const encodeReadKey = Schema.encodeEffect(PullRequestListReadKey)
const decodeReadKey = Schema.decodeEffect(PullRequestListReadKey)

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

/** What one forge contributed to an answer. */
type ForgeReadOutcome =
  | { readonly _tag: 'Read'; readonly entries: ReadonlyArray<PullRequestListEntry>; readonly totalCount: number; readonly cursor: Option.Option<string> }
  | { readonly _tag: 'SignInRequired'; readonly signIn: ForgeSignIn }
  | { readonly _tag: 'Problem'; readonly problem: PullRequestListProblem }

/** The PR list and what is built on it: the review-request count, and the refresh that invalidates it. */
export interface PullRequestListShape {
  /** One list answer, as a person asked for it; shared with identical reads for 30 seconds. */
  readonly list: (input: PullRequestListInput) => Effect.Effect<PullRequestListOutput, PrCockpitProjectsUnavailable, ProjectDirectory>
  /** Open pull requests awaiting the viewer's review, read in the background: it skips a forge under 10% of its rate limit. */
  readonly reviewRequestCount: Effect.Effect<ReviewRequestCountOutput, PrCockpitProjectsUnavailable, ProjectDirectory>
  /** Forgets every shared answer and signals every open view to read again. */
  readonly invalidate: Effect.Effect<{ readonly invalidatedAt: DateTime.Utc }>
  /** Forgets every shared answer without a signal: for a caller that sends its own (a pull request found changed). */
  readonly forgetAnswers: Effect.Effect<void>
}

/** The PR list service of this plugin generation: its 30-second answer cache and rate-limit tracking live with it. */
export class PullRequestList extends Context.Service<PullRequestList, PullRequestListShape>()('pr-cockpit/server/pull-requests/PullRequestList') {}

/**
 * The PR list: works out the repositories of every project, asks each forge's strategy for a page, applies every filter
 * again, sorts by merge readiness, and reports what it could not cover. Answers are cached 30 seconds per normalized
 * read; each forge's rate limit is tracked from its answers (`ForgeRateLimits`), and a background read skips a forge
 * under 10% of it.
 */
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
          _tag: 'Problem',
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
      // A next page continues only the forges the previous answer left unfinished.
      const searches = cursor === null ? scope.searches : scope.searches.filter(search => Object.hasOwn(cursor, search.strategy.host))
      const outcomes = yield* Effect.forEach(searches, search => readForge(search, read, filters), { concurrency: 'unbounded' })

      const entries = outcomes.flatMap(outcome => (outcome._tag === 'Read' ? outcome.entries : []))
      const signIns = outcomes.flatMap(outcome => (outcome._tag === 'SignInRequired' ? [outcome.signIn] : []))
      const forgeProblems = outcomes.flatMap((outcome): ReadonlyArray<PullRequestListProblem> =>
        outcome._tag === 'Problem' ? [outcome.problem] : outcome._tag === 'SignInRequired' ? [{ _tag: 'SignInRequired', ...outcome.signIn }] : [],
      )
      const attempted = outcomes.filter(outcome => outcome._tag !== 'Problem' || outcome.problem._tag !== 'RateLimited').length
      if (entries.length === 0 && signIns.length > 0 && signIns.length === attempted) {
        const output: PullRequestListOutput = { _tag: 'SignInRequired', forges: signIns, problems: scope.problems }
        return output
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
      return output
    })

    const answers = yield* Cache.makeWith((key: string) => Effect.flatMap(Effect.orDie(decodeReadKey(key)), readList), {
      capacity: 200,
      requireServicesAt: 'lookup',
      // A background answer that skipped a forge is not shared: the next read may find budget again.
      timeToLive: exit =>
        Exit.isSuccess(exit) && !exit.value.problems.some(problem => problem._tag === 'RateLimited') ? LIST_ANSWER_TIME_TO_LIVE : Duration.zero,
    })

    const readThroughCache = (input: PullRequestListInput, initiator: ReadInitiator) =>
      Effect.flatMap(Effect.orDie(encodeReadKey(toListRead(input, initiator))), key => Cache.get(answers, key))

    const list = (input: PullRequestListInput) => readThroughCache(input, 'user')

    /** A background read takes a person's shared answer for the same read when one is fresh, and reads on its own otherwise. */
    const listInBackground = (input: PullRequestListInput) =>
      Effect.gen(function* () {
        const shared = yield* Cache.getOption(answers, yield* Effect.orDie(encodeReadKey(toListRead(input, 'user'))))
        return Option.isSome(shared) ? shared.value : yield* readThroughCache(input, 'background')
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

/** The PR list service, with `Repositories`, `ForgeRegistry`, `RefetchSignals` and `ForgeRateLimits` still to provide. */
export const layerPullRequestList = Layer.effect(PullRequestList, makePullRequestList)
