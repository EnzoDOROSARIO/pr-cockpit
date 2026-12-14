import { Schema } from 'effect'
import { ForgeAction, MergeMethod } from './forge-capabilities.ts'
import { PullRequestListEntry } from './pull-request.ts'

/**
 * One pull request in full, as the Pull request panel shows it, in forge-neutral terms: everything its list row holds,
 * plus its description, reviewers, counts, head commit and the facts a merge depends on. Each forge strategy maps its
 * own API onto these Schemas (`ForgeStrategy.pullRequestDetail`).
 */

/** Where one reviewer stands: approved, asked for changes, only commented, or asked to review and not answered yet. */
export const ReviewerState = Schema.Literals(['approved', 'changes-requested', 'commented', 'pending-request'])
export type ReviewerState = typeof ReviewerState.Type

/** A reviewer is a person (or a bot), or a team whose review was requested as a whole. */
export const ReviewerKind = Schema.Literals(['person', 'team'])
export type ReviewerKind = typeof ReviewerKind.Type

/** One reviewer of a pull request and where their review stands. */
export const PullRequestReviewer = Schema.Struct({
  /** A person's login, or a team's `organization/team`. */
  login: Schema.String,
  kind: ReviewerKind,
  state: ReviewerState,
})
export type PullRequestReviewer = typeof PullRequestReviewer.Type

/**
 * What stands between a pull request and a merge, as the forge reports it: nothing (`clean`), the repository's rules
 * such as a required review (`blocked`), a base branch that moved on (`behind`), failing checks that are not required
 * (`unstable`), a conflict (`conflicting`), being a draft, or not computed yet (`unknown`).
 */
export const MergeStatus = Schema.Literals(['clean', 'blocked', 'behind', 'unstable', 'conflicting', 'draft', 'unknown'])
export type MergeStatus = typeof MergeStatus.Type

/**
 * The facts a merge depends on: the merge status, the merge methods the repository allows, the one it picks by default
 * for the viewer, and the actions the viewer may take on this pull request. A view narrows the forge's capabilities
 * with them (`permittedPullRequestActions`).
 */
export const PullRequestMergeFacts = Schema.Struct({
  status: MergeStatus,
  allowedMergeMethods: Schema.Array(MergeMethod),
  /** `null` when the forge names no default. */
  defaultMergeMethod: Schema.NullOr(MergeMethod),
  /** What the viewer's permissions allow on this pull request, whatever its state (a closed one cannot be merged anyway). */
  viewerPermissions: Schema.Array(ForgeAction),
})
export type PullRequestMergeFacts = typeof PullRequestMergeFacts.Type

/** A pull request in full: its list entry's fields and the rest of what the Pull request panel shows. */
export const PullRequestDetail = Schema.Struct({
  ...PullRequestListEntry.fields,
  /** The description as its author wrote it (Markdown text, never HTML); empty when there is none. */
  body: Schema.String,
  /** Who reviewed it or was asked to, each once. */
  reviewers: Schema.Array(PullRequestReviewer),
  /** Comments on the conversation, review comments excluded. */
  commentCount: Schema.Int,
  commitCount: Schema.Int,
  /** The head commit's full id: the commit its checks ran on. */
  headSha: Schema.String,
  /** The head branch lives in another repository (a fork). */
  isCrossRepository: Schema.Boolean,
  /** The owner of the repository the head branch lives in; `null` when that repository was deleted. */
  headRepositoryOwner: Schema.NullOr(Schema.String),
  mergedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  closedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  merge: PullRequestMergeFacts,
})
export type PullRequestDetail = typeof PullRequestDetail.Type
