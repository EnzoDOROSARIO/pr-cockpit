import { Schema } from 'effect'
import type { Effect, Option } from 'effect'
import type { BranchPullRequest } from '../../domain/branch-pull-request.ts'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import type { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import { ForgeHost, RepositoryRef } from '../../domain/forge-repository.ts'
import { ForgeSignInReason } from '../../domain/forge-sign-in.ts'
import type { PullRequestAction, PullRequestActionResult } from '../../domain/pull-request-action.ts'
import type { PullRequestChecks } from '../../domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestListEntry } from '../../domain/pull-request.ts'

/**
 * The forge strategy: the one interface the rest of the plugin talks to a forge through, entirely in forge-neutral
 * domain types. Each forge (GitHub today) implements it and owns everything shaped like that forge: its API, its query
 * language, how its answers map to the domain. `ForgeRegistry` picks the strategy for a repository's host.
 */

/** The forge needs the viewer to sign in (or to install its CLI) before it answers; `hint` says what to run. */
export class ForgeSignInRequired extends Schema.TaggedError<ForgeSignInRequired, { readonly brand: unique symbol }>()('ForgeSignInRequired', {
  host: ForgeHost,
  reason: ForgeSignInReason,
  message: Schema.String,
  hint: Schema.String,
}) {}

/** The forge did not answer usefully: a network failure, a server error, or an answer the strategy could not read. */
export class ForgeRequestFailed extends Schema.TaggedError<ForgeRequestFailed, { readonly brand: unique symbol }>()('ForgeRequestFailed', {
  host: ForgeHost,
  message: Schema.String,
}) {}

/** The forge shows no such repository to the viewer: it does not exist, or the viewer may not see it. */
export class ForgeRepositoryNotFound extends Schema.TaggedError<ForgeRepositoryNotFound, { readonly brand: unique symbol }>()('ForgeRepositoryNotFound', {
  repository: RepositoryRef,
  message: Schema.String,
}) {}

/** The forge shows no such pull request to the viewer: the repository or the number does not exist, or is hidden from them. */
export class ForgePullRequestNotFound extends Schema.TaggedError<ForgePullRequestNotFound, { readonly brand: unique symbol }>()('ForgePullRequestNotFound', {
  pullRequest: PullRequestTarget,
  message: Schema.String,
}) {}

/** Every failure a forge strategy reports for any request. */
export type ForgeError = ForgeSignInRequired | ForgeRequestFailed

/** The person signed in to the forge: whose pull requests are "authored" and whose review is "requested". */
export interface ForgeViewer {
  readonly login: string
}

/** One page of pull requests to fetch from one forge. */
export interface PullRequestSearchRequest {
  /** Every repository to search, all on this strategy's host. */
  readonly repositories: ReadonlyArray<RepositoryRef>
  /** The strategy applies what its forge can filter; the caller applies all of them again (`matchesPullRequestFilters`). */
  readonly filters: PullRequestFilters
  /** At most this many entries in the page. */
  readonly limit: number
  /** Where the previous page ended (`PullRequestSearchPage.cursor`), or none for the first page. */
  readonly after: Option.Option<string>
}

/** What one forge answered for a pull request search. */
export interface PullRequestSearchPage {
  readonly entries: ReadonlyArray<PullRequestListEntry>
  /** How many pull requests match in the repositories this page searched, beyond the page too. */
  readonly totalCount: number
  /** Where the next page starts; none when nothing is left. Opaque outside the strategy. */
  readonly cursor: Option.Option<string>
  /** The forge's rate limit after these requests, when it reported one. */
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

/** Where to look for a branch's pull request: the repository it targets, and the repository its head branch lives in. */
export interface BranchPullRequestRequest {
  /** The repository whose pull requests to look through (the base side). */
  readonly repository: RepositoryRef
  /** The repository the branch lives in: the same one, or a fork of it. A pull request whose head lives elsewhere is not the branch's. */
  readonly headRepository: RepositoryRef
  readonly headBranch: string
}

/** What one forge answered for a branch: its pull request (`preferredBranchPullRequest` among the candidates) and the rate limit after it. */
export interface BranchPullRequestAnswer {
  readonly pullRequest: BranchPullRequest | null
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

/** A forge, as the plugin uses it. */
export interface ForgeStrategy {
  /** The host this strategy answers for (`github.com`). */
  readonly host: ForgeHost
  /** The forge's name for a person (`GitHub`). */
  readonly forgeName: string
  /** What this forge supports, whatever the repository or viewer. */
  readonly capabilities: ForgeCapabilities
  /** Who is signed in. */
  readonly viewer: Effect.Effect<ForgeViewer, ForgeError>
  /**
   * The repository a fork was forked from; none when it is not a fork. It also tells whether the forge shows the
   * repository at all (`ForgeRepositoryNotFound`): a search silently skips a repository the viewer cannot see.
   */
  readonly forkParent: (repository: RepositoryRef) => Effect.Effect<Option.Option<RepositoryRef>, ForgeError | ForgeRepositoryNotFound>
  /** One page of pull requests across repositories, with the viewer's involvement in each; unseen repositories add nothing. */
  readonly listPullRequests: (request: PullRequestSearchRequest) => Effect.Effect<PullRequestSearchPage, ForgeError>
  /** One pull request in full: its list entry's fields, description, reviewers, counts, head commit and merge facts. */
  readonly pullRequestDetail: (pullRequest: PullRequestTarget) => Effect.Effect<PullRequestDetail, ForgeError | ForgePullRequestNotFound>
  /** Every check on the pull request's head commit, one by one, rolled up with the domain rule (`makePullRequestChecks`). */
  readonly pullRequestChecks: (pullRequest: PullRequestTarget) => Effect.Effect<PullRequestChecks, ForgeError | ForgePullRequestNotFound>
  /**
   * The pull request for a branch in one repository: among its pull requests whose head is `headBranch` in
   * `headRepository`, the newest open one, else the newest of any state (`preferredBranchPullRequest`); none when there is
   * none. A caller whose repository is a fork asks the fork and its parent (`forkParent`), each with the fork as head.
   */
  readonly pullRequestForBranch: (request: BranchPullRequestRequest) => Effect.Effect<BranchPullRequestAnswer, ForgeError | ForgeRepositoryNotFound>
  /** The pull request a web address on this forge names (its page, or one of its tabs); none for any other address. */
  readonly pullRequestTargetFromUrl: (url: URL) => Option.Option<PullRequestTarget>
  /**
   * Runs one action on a pull request as the viewer (mark ready, merge), and answers what the forge did: done, or why
   * it refused (the head moved, not permitted, blocked with the forge's reason). A merge must be refused by the forge
   * itself when the head moved from `expectedHeadSha`, not only by a read before it. Running an action already done
   * (a draft already ready, a merge already landed at that head) answers `Done`, so a retry after a lost answer is
   * safe. The caller checks capabilities and permissions first (`pullRequestActionRefusal`).
   */
  readonly runAction: (
    pullRequest: PullRequestTarget,
    action: PullRequestAction,
  ) => Effect.Effect<PullRequestActionResult, ForgeError | ForgePullRequestNotFound>
}
