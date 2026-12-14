import { Schema } from 'effect'
import type { MergeMethod } from '../../domain/forge-capabilities.ts'
import type { PullRequestActionResult } from '../../domain/pull-request-action.ts'
import type { GitHubGraphqlError } from './github-port.ts'

/**
 * GitHub's pull request actions: the read that finds what a mutation needs (the pull request's node id, state, draft
 * flag and head commit), the two mutations PR Cockpit runs (`markPullRequestReadyForReview`, `mergePullRequest` with
 * `expectedHeadOid`, so GitHub itself refuses a merge whose head moved), and GitHub's rules for reading a refusal.
 * Field and input names were checked against GitHub's schema by introspection, never by running a mutation.
 */

/** The read before an action: the pull request's node id (what a mutation names it by), state, draft flag and head commit. */
export const GITHUB_PULL_REQUEST_ACTION_TARGET_QUERY = `query PrCockpitPullRequestActionTarget($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { id state isDraft headRefOid } }
}`

export const GITHUB_MARK_PULL_REQUEST_READY_MUTATION = `mutation PrCockpitMarkPullRequestReady($pullRequestId: ID!) {
  markPullRequestReadyForReview(input: { pullRequestId: $pullRequestId }) { pullRequest { isDraft } }
}`

/** A merge pinned to the head the person saw: GitHub refuses it when the head moved (`expectedHeadOid`). */
export const GITHUB_MERGE_PULL_REQUEST_MUTATION = `mutation PrCockpitMergePullRequest($pullRequestId: ID!, $expectedHeadOid: GitObjectID!, $mergeMethod: PullRequestMergeMethod!) {
  mergePullRequest(input: { pullRequestId: $pullRequestId, expectedHeadOid: $expectedHeadOid, mergeMethod: $mergeMethod }) { pullRequest { state } }
}`

/** The pull request of an action target answer. */
const GitHubActionPullRequest = Schema.Struct({
  id: Schema.String,
  state: Schema.Literals(['OPEN', 'CLOSED', 'MERGED']),
  isDraft: Schema.Boolean,
  headRefOid: Schema.String,
})
export type GitHubActionPullRequest = typeof GitHubActionPullRequest.Type

/** The `data` of a `PrCockpitPullRequestActionTarget` answer; `null` where GitHub shows no such repository or pull request. */
export const GitHubActionTargetData = Schema.Struct({
  repository: Schema.NullOr(Schema.Struct({ pullRequest: Schema.NullOr(GitHubActionPullRequest) })),
})

/** The `data` of a mark-ready answer: the payload is `null` when GitHub refused (its `errors` say why). */
export const GitHubMarkReadyData = Schema.Struct({
  markPullRequestReadyForReview: Schema.NullOr(Schema.Struct({ pullRequest: Schema.NullOr(Schema.Struct({ isDraft: Schema.Boolean })) })),
})

/** The `data` of a merge answer: the payload is `null` when GitHub refused (its `errors` say why). */
export const GitHubMergeData = Schema.Struct({
  mergePullRequest: Schema.NullOr(Schema.Struct({ pullRequest: Schema.NullOr(Schema.Struct({ state: Schema.String })) })),
})

/** GitHub's `PullRequestMergeMethod` for each merge method. */
export const gitHubMergeMethods = { merge: 'MERGE', squash: 'SQUASH', rebase: 'REBASE' } as const satisfies Record<MergeMethod, string>

/**
 * How GitHub refused a mutation, from the `errors` it answered: `FORBIDDEN` is the viewer's permissions (or the token's),
 * `NOT_FOUND` a pull request it no longer shows, anything else a refusal with GitHub's reason (`UNPROCESSABLE`: not
 * mergeable, a required review or check, the repository's rules, a head that moved). `null` when it named no reason:
 * the answer is unreadable.
 */
export type GitHubActionRefusal =
  | { readonly _tag: 'Forbidden'; readonly message: string }
  | { readonly _tag: 'NotFound'; readonly message: string }
  | { readonly _tag: 'Refused'; readonly message: string }

export const gitHubActionRefusalOf = (errors: ReadonlyArray<GitHubGraphqlError>): GitHubActionRefusal | null => {
  const forbidden = errors.find(error => error.type === 'FORBIDDEN')
  if (forbidden !== undefined) {
    return { _tag: 'Forbidden', message: forbidden.message }
  }
  const notFound = errors.find(error => error.type === 'NOT_FOUND')
  if (notFound !== undefined) {
    return { _tag: 'NotFound', message: notFound.message }
  }
  return errors.length === 0 ? null : { _tag: 'Refused', message: errors.map(error => error.message).join(' ') }
}

/** A refusal the viewer's permissions or the forge's reason explain, as the strategy's result. */
export const resultOfGitHubRefusal = (refusal: Exclude<GitHubActionRefusal, { readonly _tag: 'NotFound' }>): PullRequestActionResult =>
  refusal._tag === 'Forbidden' ? { _tag: 'NotPermitted', message: refusal.message } : { _tag: 'Blocked', message: refusal.message }
