import { DateTime } from 'effect'
import type { PullRequestListProblem, RepositoryInScope } from '../../../plugin/contracts/pull-request-list-contract.ts'
import { ForgeHost } from '../../../plugin/domain/forge-repository.ts'
import type { ForgeSignIn } from '../../../plugin/domain/forge-sign-in.ts'
import type { PullRequestListEntry } from '../../../plugin/domain/pull-request.ts'
import { makeRepositoryRef } from '../../../plugin/testing/pull-request-fixtures.ts'
import type { PullRequestListPage } from '../queries/list-pull-requests.ts'

/**
 * List answers for the views' stories and scenes, as `ListPullRequests` pages: what a test loads with
 * `s.loaded('list', [page])`. A page arrived at `PAGE_RECEIVED_AT` unless a test says otherwise.
 */

/** When a test page reached the page: 2026-12-13 12:00 UTC. */
export const PAGE_RECEIVED_AT = Date.UTC(2026, 11, 13, 12, 0, 0)

/** `github.com/octo-org/octo-repo`, owned by the `/work/octo-repo` project. */
export const octoRepoInScope: RepositoryInScope = {
  repository: makeRepositoryRef(),
  projects: [{ path: '/work/octo-repo', name: 'octo-repo' }],
  forkParent: null,
}

/** A `Listed` page of `entries`, in scope of `octo-org/octo-repo`, with nothing more to load unless a test says so. */
export const makeListedPage = (
  entries: ReadonlyArray<PullRequestListEntry>,
  overrides: Partial<{
    readonly repositories: ReadonlyArray<RepositoryInScope>
    readonly problems: ReadonlyArray<PullRequestListProblem>
    readonly hasMore: boolean
    readonly receivedAtMillis: number
  }> = {},
): PullRequestListPage => ({
  answer: {
    _tag: 'Listed',
    entries,
    repositories: overrides.repositories ?? [octoRepoInScope],
    problems: overrides.problems ?? [],
    totalCount: entries.length,
    hasMore: overrides.hasMore ?? false,
    cursor: overrides.hasMore === true ? { 'github.com': String(entries.length) } : null,
    rateLimits: [],
    fetchedAt: DateTime.makeUnsafe(overrides.receivedAtMillis ?? PAGE_RECEIVED_AT),
  },
  receivedAtMillis: overrides.receivedAtMillis ?? PAGE_RECEIVED_AT,
})

/** GitHub with nobody signed in to `gh`, as the server reports it. */
export const githubSignedOut: ForgeSignIn = {
  host: ForgeHost.make('github.com'),
  forgeName: 'GitHub',
  reason: 'signed-out',
  message: 'Nobody is signed in to GitHub with the GitHub CLI.',
  hint: 'Run `gh auth login --hostname github.com`.',
}

/** A `SignInRequired` page: every forge in scope needs a sign-in. */
export const makeSignInRequiredPage = (forges: ReadonlyArray<ForgeSignIn> = [githubSignedOut]): PullRequestListPage => ({
  answer: { _tag: 'SignInRequired', forges, problems: [] },
  receivedAtMillis: PAGE_RECEIVED_AT,
})
