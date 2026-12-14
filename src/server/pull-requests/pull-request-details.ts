import { Cache, Context, DateTime, Duration, Effect, Exit, Layer, Option, Ref, Schema } from 'effect'
import type { PullRequestChecksOutput } from '../../contracts/pull-request-checks-contract.ts'
import type { PullRequestDetailOutput } from '../../contracts/pull-request-detail-contract.ts'
import type { RefetchSignal } from '../../contracts/pull-request-refresh-contracts.ts'
import type { PullRequestChecks } from '../../domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import type { ForgeError, ForgePullRequestNotFound, ForgeStrategy } from '../forge/forge-strategy.ts'
import { PullRequestList } from './pull-request-list.ts'
import { RefetchSignals } from './refetch-signals.ts'

/** How long one open pull request's detail is shared between callers. */
const DETAIL_TIME_TO_LIVE = Duration.seconds(60)
/** How long a merged pull request's detail is shared: little about it changes any more. */
const MERGED_DETAIL_TIME_TO_LIVE = Duration.minutes(10)
/** How long one pull request's checks are shared: they move while CI runs. */
const CHECKS_TIME_TO_LIVE = Duration.seconds(15)

/**
 * A cache key per pull request, case-folded so two spellings of one repository share an answer: the target as JSON,
 * decoded again by the cache's lookup. The forge answers the folded spelling the same (repository names are not case
 * sensitive on a forge), with the repository's own spelling in the detail.
 */
const PullRequestTargetKey = Schema.fromJsonString(PullRequestTarget)
const encodeTargetKey = Schema.encodeEffect(PullRequestTargetKey)
const decodeTargetKey = Schema.decodeEffect(PullRequestTargetKey)
const cacheKeyOf = (target: PullRequestTarget) => Effect.orDie(encodeTargetKey({ ...target, repository: target.repository.toLowerCase() }))

/** The failures a forge reports for one pull request, as the operations' outcomes. */
export type PullRequestReadFailure = Exclude<PullRequestDetailOutput, { readonly _tag: 'Found' }>

/** A forge's failure about one pull request (a sign-in, no such pull request, a failed request) as the operations' outcome. */
export const pullRequestReadFailureOf = (strategy: ForgeStrategy, error: ForgeError | ForgePullRequestNotFound): PullRequestReadFailure => {
  switch (error._tag) {
    case 'ForgeSignInRequired':
      return { _tag: 'SignInRequired', host: error.host, forgeName: strategy.forgeName, reason: error.reason, message: error.message, hint: error.hint }
    case 'ForgePullRequestNotFound':
      return { _tag: 'NotFound', message: error.message }
    case 'ForgeRequestFailed':
      return { _tag: 'ForgeRequestFailed', host: error.host, forgeName: strategy.forgeName, message: error.message }
  }
}

/** What a list row shows of a detail: when one of these changes, the list is read again. */
const listFactsOfDetail = (detail: PullRequestDetail): string =>
  JSON.stringify([
    detail.title,
    detail.state,
    detail.isDraft,
    detail.mergeability,
    detail.reviewDecision,
    detail.checksState,
    detail.headSha,
    detail.updatedAt.epochMilliseconds,
  ])

/** What a list row shows of checks: their rollup, on which commit. */
const listFactsOfChecks = (checks: PullRequestChecks): string => JSON.stringify([checks.headSha, checks.rollup])

/** One pull request's detail and checks, and the refresh that forgets them. */
export interface PullRequestDetailsShape {
  /** One pull request in full (`prCockpit.pullRequests.detail`); shared for 60 seconds, 10 minutes once merged. */
  readonly detail: (target: PullRequestTarget) => Effect.Effect<PullRequestDetailOutput>
  /**
   * One pull request read from the forge now, whatever is shared (the read replaces the shared answer), with no
   * refetch signal: what an action checks the viewer's permissions and the head commit against.
   */
  readonly readFreshDetail: (target: PullRequestTarget) => Effect.Effect<PullRequestDetailOutput>
  /** Every check on one pull request's head commit (`prCockpit.pullRequests.checks`); shared for 15 seconds. */
  readonly checks: (target: PullRequestTarget) => Effect.Effect<PullRequestChecksOutput>
  /**
   * The refresh (`prCockpit.pullRequests.invalidate`): with a pull request, forgets its shared detail and checks and
   * signals that pull request; without, forgets every shared answer, the list's included, and signals everything.
   */
  readonly invalidate: (target: Option.Option<PullRequestTarget>) => Effect.Effect<{ readonly invalidatedAt: DateTime.Utc }>
}

/** The pull request detail service of this plugin generation: its detail and checks caches live with it. */
export class PullRequestDetails extends Context.Service<PullRequestDetails, PullRequestDetailsShape>()('pr-cockpit/server/pull-requests/PullRequestDetails') {}

/**
 * One pull request's detail and checks: asks the strategy of the pull request's host, answers its failures as outcomes,
 * and shares each answer (detail 60 seconds or 10 minutes once merged, checks 15 seconds; failures are never shared).
 * A fresh read that finds the facts a list row shows changed since the last read forgets the list's shared answers and
 * signals `pull-request-changed`, so every open list reads that pull request again.
 */
export const makePullRequestDetails: Effect.Effect<PullRequestDetailsShape, never, ForgeRegistry | RefetchSignals | PullRequestList> = Effect.gen(function* () {
  const registry = yield* ForgeRegistry
  const refetchSignals = yield* RefetchSignals
  const pullRequestList = yield* PullRequestList
  /** The list facts each pull request's last fresh read found, per read kind (`detail:` or `checks:` + its cache key). */
  const lastListFacts = yield* Ref.make<ReadonlyMap<string, string>>(new Map())

  /** Notes what a fresh read found; when it differs from the last read, the list reads that pull request again. */
  const noteListFacts = Effect.fnUntraced(function* (factsKey: string, target: PullRequestTarget, facts: string) {
    const previous = (yield* Ref.get(lastListFacts)).get(factsKey)
    yield* Ref.update(lastListFacts, known => new Map([...known, [factsKey, facts]]))
    if (previous !== undefined && previous !== facts) {
      yield* pullRequestList.forgetAnswers
      const signal: RefetchSignal = { reason: 'pull-request-changed', at: yield* DateTime.now, pullRequest: target }
      yield* refetchSignals.publish(signal)
    }
  })

  const readDetail = Effect.fn('PullRequestDetails.readDetail')(function* (key: string) {
    const target = yield* Effect.orDie(decodeTargetKey(key))
    const strategy = registry.strategyFor(target.host)
    if (Option.isNone(strategy)) {
      const unsupported: PullRequestDetailOutput = { _tag: 'UnsupportedHost', host: target.host, message: `No forge PR Cockpit knows serves ${target.host}` }
      return unsupported
    }
    const read = yield* Effect.result(strategy.value.pullRequestDetail(target))
    if (read._tag === 'Failure') {
      return pullRequestReadFailureOf(strategy.value, read.failure)
    }
    yield* noteListFacts(`detail:${key}`, target, listFactsOfDetail(read.success))
    const found: PullRequestDetailOutput = {
      _tag: 'Found',
      detail: read.success,
      forgeName: strategy.value.forgeName,
      capabilities: strategy.value.capabilities,
      fetchedAt: yield* DateTime.now,
    }
    return found
  })

  const readChecks = Effect.fn('PullRequestDetails.readChecks')(function* (key: string) {
    const target = yield* Effect.orDie(decodeTargetKey(key))
    const strategy = registry.strategyFor(target.host)
    if (Option.isNone(strategy)) {
      const unsupported: PullRequestChecksOutput = { _tag: 'UnsupportedHost', host: target.host, message: `No forge PR Cockpit knows serves ${target.host}` }
      return unsupported
    }
    const read = yield* Effect.result(strategy.value.pullRequestChecks(target))
    if (read._tag === 'Failure') {
      return pullRequestReadFailureOf(strategy.value, read.failure)
    }
    yield* noteListFacts(`checks:${key}`, target, listFactsOfChecks(read.success))
    const found: PullRequestChecksOutput = { _tag: 'Found', checks: read.success, fetchedAt: yield* DateTime.now }
    return found
  })

  const details = yield* Cache.makeWith(readDetail, {
    capacity: 200,
    timeToLive: exit =>
      Exit.isSuccess(exit) && exit.value._tag === 'Found'
        ? exit.value.detail.state === 'merged'
          ? MERGED_DETAIL_TIME_TO_LIVE
          : DETAIL_TIME_TO_LIVE
        : Duration.zero,
  })
  const checks = yield* Cache.makeWith(readChecks, {
    capacity: 200,
    timeToLive: exit => (Exit.isSuccess(exit) && exit.value._tag === 'Found' ? CHECKS_TIME_TO_LIVE : Duration.zero),
  })

  const invalidate = (target: Option.Option<PullRequestTarget>) =>
    Option.match(target, {
      onNone: () =>
        Effect.gen(function* () {
          yield* Cache.invalidateAll(details)
          yield* Cache.invalidateAll(checks)
          return yield* pullRequestList.invalidate
        }),
      onSome: pullRequest =>
        Effect.gen(function* () {
          const key = yield* cacheKeyOf(pullRequest)
          yield* Cache.invalidate(details, key)
          yield* Cache.invalidate(checks, key)
          const invalidatedAt = yield* DateTime.now
          const signal: RefetchSignal = { reason: 'invalidated', at: invalidatedAt, pullRequest }
          yield* refetchSignals.publish(signal)
          return { invalidatedAt }
        }),
    }).pipe(Effect.withSpan('PullRequestDetails.invalidate'))

  return PullRequestDetails.of({
    detail: target => Effect.flatMap(cacheKeyOf(target), key => Cache.get(details, key)),
    readFreshDetail: target =>
      Effect.flatMap(cacheKeyOf(target), key => Effect.andThen(Cache.invalidate(details, key), Cache.get(details, key))).pipe(
        Effect.withSpan('PullRequestDetails.readFreshDetail'),
      ),
    checks: target => Effect.flatMap(cacheKeyOf(target), key => Cache.get(checks, key)),
    invalidate,
  })
})

/** The pull request detail service, with `ForgeRegistry`, `RefetchSignals` and `PullRequestList` still to provide. */
export const layerPullRequestDetails = Layer.effect(PullRequestDetails, makePullRequestDetails)
