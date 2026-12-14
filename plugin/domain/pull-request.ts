import { Schema } from 'effect'
import { RepositoryRef } from './forge-repository.ts'

/**
 * A pull request as the PR list shows it, in forge-neutral terms: every forge strategy maps its own API onto these
 * Schemas, and the views decode the list operation's answer with them. Dates are `DateTime.Utc` values, ISO strings on
 * the wire.
 */

/** Where a pull request is in its life. A draft is an open pull request with `isDraft` set, not a state of its own. */
export const PullRequestState = Schema.Literals(['open', 'closed', 'merged'])
export type PullRequestState = typeof PullRequestState.Type

/** The checks on a pull request's head commit, rolled up (`rollupChecksState`); `none` when no check ran. */
export const ChecksState = Schema.Literals(['passing', 'failing', 'pending', 'none'])
export type ChecksState = typeof ChecksState.Type

/** What reviewers decided; `none` when the repository requires no review and nobody decided. */
export const ReviewDecision = Schema.Literals(['approved', 'changes-requested', 'review-required', 'none'])
export type ReviewDecision = typeof ReviewDecision.Type

/** Whether the head branch merges into the base branch cleanly; `unknown` while the forge has not computed it. */
export const Mergeability = Schema.Literals(['mergeable', 'conflicting', 'unknown'])
export type Mergeability = typeof Mergeability.Type

/** How the signed-in person (the viewer) is involved: they wrote it, their review is requested, or neither. */
export const ViewerInvolvement = Schema.Literals(['authored', 'review-requested', 'other'])
export type ViewerInvolvement = typeof ViewerInvolvement.Type

/** A pull request's number within its repository (`#42`). */
export const PullRequestNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).pipe(Schema.brand('PullRequestNumber'))
export type PullRequestNumber = typeof PullRequestNumber.Type

/** Who opened the pull request. */
export const PullRequestAuthor = Schema.Struct({
  login: Schema.String,
  avatarUrl: Schema.String,
})
export type PullRequestAuthor = typeof PullRequestAuthor.Type

/** A label on a pull request, with its colour as six hex digits and no `#` (`d73a4a`). */
export const PullRequestLabel = Schema.Struct({
  name: Schema.String,
  color: Schema.String,
})
export type PullRequestLabel = typeof PullRequestLabel.Type

/** How big the change is, when the forge reports it in a list. */
export const PullRequestChangeSize = Schema.Struct({
  additions: Schema.Int,
  deletions: Schema.Int,
  changedFiles: Schema.Int,
})
export type PullRequestChangeSize = typeof PullRequestChangeSize.Type

/** One row of the PR list. */
export const PullRequestListEntry = Schema.Struct({
  repository: RepositoryRef,
  number: PullRequestNumber,
  title: Schema.String,
  /** The pull request's page on the forge. */
  url: Schema.String,
  state: PullRequestState,
  isDraft: Schema.Boolean,
  /** `null` when the account that opened it no longer exists. */
  author: Schema.NullOr(PullRequestAuthor),
  headBranch: Schema.String,
  baseBranch: Schema.String,
  labels: Schema.Array(PullRequestLabel),
  checksState: ChecksState,
  reviewDecision: ReviewDecision,
  mergeability: Mergeability,
  /** `null` when the forge does not report sizes in a list. */
  changeSize: Schema.NullOr(PullRequestChangeSize),
  createdAt: Schema.DateTimeUtcFromString,
  updatedAt: Schema.DateTimeUtcFromString,
  involvement: ViewerInvolvement,
})
export type PullRequestListEntry = typeof PullRequestListEntry.Type
