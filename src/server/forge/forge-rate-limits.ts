import { Context, DateTime, Effect, Layer, Option, Ref } from 'effect'
import { allowsBackgroundRead } from '../../domain/forge-rate-limit.ts'
import type { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import type { ForgeHost } from '../../domain/forge-repository.ts'

/**
 * Each forge's rate limit as its last answer reported it, shared by every reader of this plugin generation: the PR list,
 * the review-request badge and the thread link sweep record what they learn here, and a background read (one nobody
 * asked for) asks here first whether it may spend the budget: it stops under 10% of the rate limit.
 */
export interface ForgeRateLimitsShape {
  /** Notes the rate limit an answer reported; nothing when it reported none. */
  readonly record: (rateLimit: Option.Option<ForgeRateLimit>) => Effect.Effect<void>
  /** The last rate limit a host reported; none before its first answer. */
  readonly latest: (host: ForgeHost) => Effect.Effect<Option.Option<ForgeRateLimit>>
  /** Whether a background read may go to this host now: yes until it reports a rate limit, then while 10% remains or once it reset. */
  readonly allowsBackgroundRead: (host: ForgeHost) => Effect.Effect<boolean>
  /** Every host's last rate limit. */
  readonly known: Effect.Effect<ReadonlyArray<ForgeRateLimit>>
}

/** The rate limits of this plugin generation's forges. */
export class ForgeRateLimits extends Context.Service<ForgeRateLimits, ForgeRateLimitsShape>()('pr-cockpit/server/forge/ForgeRateLimits') {}

/** Rate limits kept in memory, per host: a new generation starts knowing none, and learns them from its first answers. */
export const makeForgeRateLimits: Effect.Effect<ForgeRateLimitsShape> = Effect.gen(function* () {
  const byHost = yield* Ref.make<ReadonlyMap<ForgeHost, ForgeRateLimit>>(new Map())

  const latest = (host: ForgeHost) => Effect.map(Ref.get(byHost), known => Option.fromUndefinedOr(known.get(host)))

  return ForgeRateLimits.of({
    record: rateLimit =>
      Option.match(rateLimit, {
        onNone: () => Effect.void,
        onSome: reported => Ref.update(byHost, known => new Map([...known, [reported.host, reported]])),
      }),
    latest,
    allowsBackgroundRead: host =>
      Effect.gen(function* () {
        const known = yield* latest(host)
        return Option.isNone(known) || allowsBackgroundRead(known.value, yield* DateTime.now)
      }),
    known: Effect.map(Ref.get(byHost), known => [...known.values()]),
  })
})

export const layerForgeRateLimits = Layer.effect(ForgeRateLimits, makeForgeRateLimits)
