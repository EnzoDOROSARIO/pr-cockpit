import { Effect, Option, Schema } from 'effect'
import type { ForgeHost } from '../../domain/forge-repository.ts'
import type { PullRequestActionResult } from '../../domain/pull-request-action.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ForgeRequestFailed } from '../forge/forge-strategy.ts'
import type { ForgeError, ForgePullRequestNotFound } from '../forge/forge-strategy.ts'
import { resultOfGitHubRefusal } from './github-pull-request-actions.ts'
import type { GitHubActionPullRequest } from './github-pull-request-actions.ts'
import type { GitHubGraphqlVariables } from './github-port.ts'

/** Creates a new pull request that reverses a merged pull request. */
export const GITHUB_REVERT_PULL_REQUEST_MUTATION = `mutation PrCockpitRevertPullRequest($pullRequestId: ID!) {
  revertPullRequest(input: { pullRequestId: $pullRequestId }) {
    revertPullRequest { id }
  }
}`

export const GitHubRevertPullRequestData = Schema.Struct({
  revertPullRequest: Schema.NullOr(
    Schema.Struct({
      revertPullRequest: Schema.NullOr(Schema.Struct({ id: Schema.String })),
    }),
  ),
})

const decodeRevertData = Schema.decodeUnknownOption(GitHubRevertPullRequestData)

export type GitHubRevertMutationOutcome =
  | { readonly _tag: 'Accepted'; readonly data: unknown }
  | { readonly _tag: 'Unconfirmed'; readonly message: string }
  | { readonly _tag: 'Forbidden'; readonly message: string }
  | { readonly _tag: 'Refused'; readonly message: string }

export interface GitHubRevertContext {
  readonly host: ForgeHost
  readonly readActionTarget: (pullRequest: PullRequestTarget) => Effect.Effect<GitHubActionPullRequest, ForgeError | ForgePullRequestNotFound>
  readonly sendMutation: (
    pullRequest: PullRequestTarget,
    what: { readonly name: string; readonly lost: string },
    mutation: string,
    variables: GitHubGraphqlVariables,
    accepted: (data: unknown) => boolean,
  ) => Effect.Effect<GitHubRevertMutationOutcome, ForgeError | ForgePullRequestNotFound>
}

export const gitHubRevertLostMessage = (pullRequest: PullRequestTarget): string =>
  `GitHub did not confirm whether the revert pull request for ${pullRequest.repository}#${pullRequest.number} was opened. The result is unknown: look at the pull request list first before you try again.`

export const revertGitHubPullRequest = (
  context: GitHubRevertContext,
  pullRequest: PullRequestTarget,
): Effect.Effect<PullRequestActionResult, ForgeError | ForgePullRequestNotFound> =>
  Effect.gen(function* () {
    const found = yield* context.readActionTarget(pullRequest)
    if (found.state !== 'MERGED') {
      return {
        _tag: 'Blocked',
        message: `${pullRequest.repository}#${pullRequest.number} is not merged: only a merged pull request can be reverted.`,
      } satisfies PullRequestActionResult
    }
    const outcome = yield* context.sendMutation(
      pullRequest,
      { name: 'revert', lost: 'opening the revert pull request for' },
      GITHUB_REVERT_PULL_REQUEST_MUTATION,
      { pullRequestId: found.id },
      data => Option.exists(decodeRevertData(data), answer => answer.revertPullRequest !== null && answer.revertPullRequest.revertPullRequest !== null),
    )
    if (outcome._tag === 'Accepted') {
      return { _tag: 'Done' } satisfies PullRequestActionResult
    }
    if (outcome._tag === 'Unconfirmed') {
      return yield* new ForgeRequestFailed({ host: context.host, message: gitHubRevertLostMessage(pullRequest) })
    }
    return resultOfGitHubRefusal(outcome)
  })
