import { Option, Schema } from 'effect'
import type { Effect } from 'effect'
import type { BranchPullRequest } from '../../domain/branch-pull-request.ts'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import type { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import { ForgeHost, RepositoryRef } from '../../domain/forge-repository.ts'
import { ForgeSignInReason } from '../../domain/forge-sign-in.ts'
import type { PullRequestAction, PullRequestActionResult } from '../../domain/pull-request-action.ts'
import type { PullRequestChecks } from '../../domain/pull-request-checks.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import type { PullRequestFiles } from '../../domain/pull-request-files.ts'
import type { PullRequestFilters } from '../../domain/pull-request-filters.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestListEntry } from '../../domain/pull-request.ts'

export class ForgeSignInRequired extends Schema.TaggedError<ForgeSignInRequired, { readonly brand: unique symbol }>()('ForgeSignInRequired', {
  host: ForgeHost,
  reason: ForgeSignInReason,
  message: Schema.String,
  hint: Schema.String,
}) {}

export class ForgeRequestFailed extends Schema.TaggedError<ForgeRequestFailed, { readonly brand: unique symbol }>()('ForgeRequestFailed', {
  host: ForgeHost,
  message: Schema.String,
}) {}

export class ForgeRepositoryNotFound extends Schema.TaggedError<ForgeRepositoryNotFound, { readonly brand: unique symbol }>()('ForgeRepositoryNotFound', {
  repository: RepositoryRef,
  message: Schema.String,
}) {}

export class ForgePullRequestNotFound extends Schema.TaggedError<ForgePullRequestNotFound, { readonly brand: unique symbol }>()('ForgePullRequestNotFound', {
  pullRequest: PullRequestTarget,
  message: Schema.String,
}) {}

export type ForgeError = ForgeSignInRequired | ForgeRequestFailed

export interface ForgeViewer {
  readonly login: string
}

export interface PullRequestSearchRequest {
  readonly repositories: ReadonlyArray<RepositoryRef>
  readonly filters: PullRequestFilters
  readonly limit: number
  readonly after: Option.Option<string>
}

export interface PullRequestSearchPage {
  readonly entries: ReadonlyArray<PullRequestListEntry>
  readonly totalCount: number
  readonly cursor: Option.Option<string>
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

export type RepositoryLookup =
  | { readonly _tag: 'Visible'; readonly forkParent: Option.Option<RepositoryRef> }
  | { readonly _tag: 'NotVisible'; readonly message: string }

export const forkParentOfLookup = (lookup: RepositoryLookup): Option.Option<RepositoryRef> => (lookup._tag === 'Visible' ? lookup.forkParent : Option.none())

export interface BranchPullRequestRequest {
  readonly repository: RepositoryRef
  readonly headRepository: RepositoryRef
  readonly headBranch: string
}

export interface BranchPullRequestAnswer {
  readonly pullRequest: BranchPullRequest | null
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

export interface ForgeStrategy {
  readonly host: ForgeHost
  /** Other hosts that serve this forge's repositories over SSH only: a remote there names a repository of `host`. */
  readonly sshHosts: ReadonlyArray<ForgeHost>
  readonly forgeName: string
  readonly capabilities: ForgeCapabilities
  readonly viewer: Effect.Effect<ForgeViewer, ForgeError>
  readonly lookUpRepository: (repository: RepositoryRef) => Effect.Effect<RepositoryLookup, ForgeError>
  readonly listPullRequests: (request: PullRequestSearchRequest) => Effect.Effect<PullRequestSearchPage, ForgeError>
  readonly pullRequestDetail: (pullRequest: PullRequestTarget) => Effect.Effect<PullRequestDetail, ForgeError | ForgePullRequestNotFound>
  readonly pullRequestChecks: (pullRequest: PullRequestTarget) => Effect.Effect<PullRequestChecks, ForgeError | ForgePullRequestNotFound>
  readonly pullRequestFiles: (pullRequest: PullRequestTarget) => Effect.Effect<PullRequestFiles, ForgeError | ForgePullRequestNotFound>
  readonly pullRequestForBranch: (request: BranchPullRequestRequest) => Effect.Effect<BranchPullRequestAnswer, ForgeError | ForgeRepositoryNotFound>
  readonly pullRequestTargetFromUrl: (url: URL) => Option.Option<PullRequestTarget>
  readonly runAction: (
    pullRequest: PullRequestTarget,
    action: PullRequestAction,
  ) => Effect.Effect<PullRequestActionResult, ForgeError | ForgePullRequestNotFound>
}
