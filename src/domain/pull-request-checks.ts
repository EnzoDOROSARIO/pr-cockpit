import { Schema } from 'effect'
import { CheckOutcome, rollupChecksState } from './checks-rollup.ts'
import { ChecksState } from './pull-request.ts'

/**
 * The checks on a pull request's head commit, one by one, in forge-neutral terms: what the Pull request panel lists
 * under its rollup. Each forge strategy maps its own CI jobs and commit statuses onto these Schemas
 * (`ForgeStrategy.pullRequestChecks`).
 */

/** One check on the head commit: a CI job or a commit status, how it stands, and where its log lives. */
export const PullRequestCheck = Schema.Struct({
  name: Schema.String,
  /** The group the check belongs to, such as the CI workflow that ran it; `null` for a check in none. */
  workflow: Schema.NullOr(Schema.String),
  status: CheckOutcome,
  /** The check's own page (its log); `null` when the forge links none. */
  detailsUrl: Schema.NullOr(Schema.String),
  /** Whether the repository requires it to pass before a merge; `null` when the forge does not say. */
  isRequired: Schema.NullOr(Schema.Boolean),
  startedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  completedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
})
export type PullRequestCheck = typeof PullRequestCheck.Type

/** Every check on a pull request's head commit, and their rollup (always `rollupChecksState` of their statuses). */
export const PullRequestChecks = Schema.Struct({
  /** The commit the checks ran on. */
  headSha: Schema.String,
  checks: Schema.Array(PullRequestCheck),
  rollup: ChecksState,
})
export type PullRequestChecks = typeof PullRequestChecks.Type

/** The checks of a head commit, rolled up with the domain rule, so the rollup agrees with the PR list's. */
export const makePullRequestChecks = (headSha: string, checks: ReadonlyArray<PullRequestCheck>): PullRequestChecks => ({
  headSha,
  checks,
  rollup: rollupChecksState(checks.map(check => check.status)),
})

/** Where each status sorts: failed first, then waiting, then done. */
const statusRank: Readonly<Record<CheckOutcome, number>> = {
  failure: 0,
  cancelled: 1,
  'action-required': 2,
  pending: 3,
  success: 4,
  neutral: 5,
  skipped: 6,
}

/**
 * Sorts checks failing first, into a new array: failed, cancelled, waiting for an action, running, passed, neutral,
 * skipped; within one status the required ones first, then by workflow and name.
 */
export const sortChecksFailingFirst = (checks: ReadonlyArray<PullRequestCheck>): ReadonlyArray<PullRequestCheck> =>
  checks.toSorted(
    (left, right) =>
      statusRank[left.status] - statusRank[right.status] ||
      Number(right.isRequired === true) - Number(left.isRequired === true) ||
      (left.workflow ?? '').localeCompare(right.workflow ?? '') ||
      left.name.localeCompare(right.name),
  )

/** How many checks stand where: failed or cancelled, waiting (running or for an action), passed, skipped or neutral. */
export interface CheckStandingCounts {
  readonly failing: number
  readonly waiting: number
  readonly passing: number
  readonly skipped: number
}

/** Counts checks by standing, for a rollup line such as "2 failing, 1 in progress, 8 successful". */
export const countChecksByStanding = (checks: ReadonlyArray<PullRequestCheck>): CheckStandingCounts => {
  const count = (statuses: ReadonlyArray<CheckOutcome>) => checks.filter(check => statuses.includes(check.status)).length
  return {
    failing: count(['failure', 'cancelled']),
    waiting: count(['pending', 'action-required']),
    passing: count(['success']),
    skipped: count(['skipped', 'neutral']),
  }
}
