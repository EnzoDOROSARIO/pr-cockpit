import { Option, Schema } from 'effect'
import { repositoryKey } from '../../domain/forge-repository.ts'
import type { ForgeHost, RepositoryRef } from '../../domain/forge-repository.ts'
import type { BranchPullRequest } from '../../domain/branch-pull-request.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { GitHubSearchPullRequest, toPullRequestListEntry } from './github-pull-request-mapping.ts'
import type { GitHubEntryContext } from './github-pull-request-mapping.ts'

/**
 * GitHub's pull requests for a branch: the query behind `ForgeStrategy.pullRequestForBranch`, its answer as Schemas,
 * and how a pull request's web address names it.
 */

/**
 * The pull requests of one repository whose head is a branch, newest first (`repository.pullRequests(headRefName:)`):
 * the search fields, plus when each closed and the repository its head lives in. GitHub matches the head's name in
 * every repository, forks included; `headRepository` tells them apart.
 */
export const GITHUB_BRANCH_PULL_REQUESTS_QUERY = `query PrCockpitBranchPullRequests($owner: String!, $name: String!, $headRefName: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(headRefName: $headRefName, first: 20, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes {
        number title url state isDraft createdAt updatedAt closedAt
        additions deletions changedFiles
        headRefName baseRefName mergeable reviewDecision
        author { login avatarUrl }
        repository { name owner { login } }
        headRepository { name owner { login } }
        labels(first: 20) { nodes { name color } }
        reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } } } }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`

/** One pull request of a branch answer: a search result, when it closed, and its head's repository (`null` once deleted). */
const GitHubBranchPullRequest = Schema.Struct({
  ...GitHubSearchPullRequest.fields,
  closedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  headRepository: Schema.NullOr(Schema.Struct({ name: Schema.String, owner: Schema.Struct({ login: Schema.String }) })),
})

/** The `data` of a `PrCockpitBranchPullRequests` answer; `repository` is `null` when GitHub does not show it. */
export const GitHubBranchPullRequestsData = Schema.Struct({
  repository: Schema.NullOr(Schema.Struct({ pullRequests: Schema.Struct({ nodes: Schema.Array(Schema.NullOr(GitHubBranchPullRequest)) }) })),
})
export type GitHubBranchPullRequestsData = typeof GitHubBranchPullRequestsData.Type

/** The answer's pull requests whose head lives in `headRepository`, as candidates for the branch. */
export const toBranchPullRequests = (
  nodes: NonNullable<GitHubBranchPullRequestsData['repository']>['pullRequests']['nodes'],
  headRepository: RepositoryRef,
  context: GitHubEntryContext,
): ReadonlyArray<BranchPullRequest> =>
  nodes.flatMap(node => {
    if (node === null || node.headRepository === null) {
      return []
    }
    const head: RepositoryRef = { host: context.host, owner: node.headRepository.owner.login, name: node.headRepository.name }
    return repositoryKey(head) === repositoryKey(headRepository) ? [{ entry: toPullRequestListEntry(node, context), closedAt: node.closedAt }] : []
  })

/** A pull request's page on GitHub: `/owner/name/pull/42`, with anything after (`/files`, `#discussion_r1`). */
const GITHUB_PULL_REQUEST_PATH = /^\/(?<owner>[^/]+)\/(?<name>[^/]+)\/pull\/(?<number>\d{1,9})(?:\/.*)?$/u

const decodeTarget = Schema.decodeUnknownOption(PullRequestTarget)

/** The pull request a GitHub address names, on `host`; none for another host or any page but a pull request's. */
export const gitHubPullRequestTargetFromUrl = (host: ForgeHost, url: URL): Option.Option<PullRequestTarget> => {
  if (url.hostname.toLowerCase() !== host) {
    return Option.none()
  }
  const groups = GITHUB_PULL_REQUEST_PATH.exec(url.pathname)?.groups
  return groups === undefined ? Option.none() : decodeTarget({ host, repository: `${groups.owner}/${groups.name}`, number: Number(groups.number) })
}
