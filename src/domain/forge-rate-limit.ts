import { Schema } from 'effect'
import type { DateTime } from 'effect'
import { ForgeHost } from './forge-repository.ts'

/** A forge's API rate limit as its last answer reported it: how many requests (or points) remain until `resetAt`. */
export const ForgeRateLimit = Schema.Struct({
  host: ForgeHost,
  /** Which budget: a forge may count its APIs apart (`graphql`, `core`). */
  resource: Schema.String,
  limit: Schema.Int,
  remaining: Schema.Int,
  resetAt: Schema.DateTimeUtcFromString,
})
export type ForgeRateLimit = typeof ForgeRateLimit.Type

/** The share of the rate limit kept for what a person asks for: background reads stop below it. */
const backgroundReadFloor = 0.1

/**
 * Whether a background read (one nobody asked for, such as a badge refresh) may spend this budget: yes while at least
 * 10% of it remains, and again once it has reset.
 */
export const allowsBackgroundRead = (rateLimit: ForgeRateLimit, now: DateTime.Utc): boolean =>
  now.epochMilliseconds >= rateLimit.resetAt.epochMilliseconds || rateLimit.remaining >= rateLimit.limit * backgroundReadFloor
