import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { ForgeRateLimit } from '../domain/forge-rate-limit.ts'
import { ForgeHost, ProjectRef, RepositoryRef, RepositoryUnreadableReason } from '../domain/forge-repository.ts'
import { ForgeSignIn, ForgeSignInReason } from '../domain/forge-sign-in.ts'
import { ChecksFilter, DraftFilter, InvolvementFilter, PullRequestStateFilter, ReviewFilter } from '../domain/pull-request-filters.ts'
import { PullRequestListEntry } from '../domain/pull-request.ts'

/**
 * `prCockpit.pullRequests.list`: the PR list, across the repositories of every NOTREcode project. Views import these
 * Schemas to call it and decode its answer; the server implements it in src/server/pull-requests/.
 */

/** At most this many pull requests per forge in one answer; `cursor` continues. */
export const PULL_REQUEST_LIST_LIMIT_MAX = 500
/** How many pull requests per forge an answer holds when the caller sets no `limit`. */
export const PULL_REQUEST_LIST_LIMIT_DEFAULT = 100

/**
 * Where the next answer starts, per forge host: opaque, handed back as the previous answer's `cursor`. A JSON string on
 * the wire, so the kernel refuses a malformed one before the list runs.
 */
export const PullRequestListCursor = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))
export type PullRequestListCursor = typeof PullRequestListCursor.Type

/** Filters and paging; every key is optional and defaults to open pull requests of anyone, drafts included, in every project. */
export const PullRequestListInput = Schema.Struct({
  state: Schema.optionalKey(PullRequestStateFilter).annotate({ description: 'open (default), closed, merged or all.' }),
  involvement: Schema.optionalKey(InvolvementFilter).annotate({
    description: 'all (default), authored (the viewer opened it) or reviewing (the viewer’s review is requested).',
  }),
  project: Schema.optionalKey(Schema.String).annotate({ description: 'Absolute path of one NOTREcode project: only its repositories.' }),
  draft: Schema.optionalKey(DraftFilter).annotate({ description: 'any (default), only or hide.' }),
  review: Schema.optionalKey(ReviewFilter).annotate({ description: 'any (default), approved, changes-requested, review-required or none.' }),
  checks: Schema.optionalKey(ChecksFilter).annotate({ description: 'any (default), passing, failing, pending or none.' }),
  search: Schema.optionalKey(Schema.String).annotate({
    description: 'Words that must all appear in the title, #number, author, branches, labels or owner/name.',
  }),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: PULL_REQUEST_LIST_LIMIT_MAX }))).annotate({
    description: `At most this many pull requests per forge (default ${PULL_REQUEST_LIST_LIMIT_DEFAULT}, at most ${PULL_REQUEST_LIST_LIMIT_MAX}).`,
  }),
  cursor: Schema.optionalKey(PullRequestListCursor).annotate({
    description: 'The `cursor` of the previous answer, to load the next pull requests with the same filters.',
  }),
})
export type PullRequestListInput = typeof PullRequestListInput.Type

/** A repository the list covers: the projects it belongs to, and the repository it was forked from. */
export const RepositoryInScope = Schema.Struct({
  repository: RepositoryRef,
  /** The projects whose `origin` is this repository, or is a fork of it. */
  projects: Schema.Array(ProjectRef),
  /** The parent repository when this one is a fork; the parent is listed in scope too. */
  forkParent: Schema.NullOr(RepositoryRef),
})
export type RepositoryInScope = typeof RepositoryInScope.Type

/** Something the list could not cover; the rest of the list is still there, so a view shows these as a banner. */
export const PullRequestListProblem = Schema.TaggedUnion({
  /** No forge strategy serves the repository's host. */
  UnsupportedHost: { repository: RepositoryRef, projects: Schema.Array(ProjectRef), message: Schema.String },
  /** The project's repository could not be read from its git `origin` (not a repository, no origin…). */
  RepositoryUnreadable: { project: ProjectRef, reason: RepositoryUnreadableReason, message: Schema.String },
  /** The forge shows no such repository to the viewer. */
  RepositoryNotFound: { repository: RepositoryRef, projects: Schema.Array(ProjectRef), message: Schema.String },
  /** The forge needs the viewer to sign in; its repositories are left out. */
  SignInRequired: { host: ForgeHost, forgeName: Schema.String, reason: ForgeSignInReason, message: Schema.String, hint: Schema.String },
  /** The forge did not answer usefully; its repositories are left out. */
  ForgeRequestFailed: { host: ForgeHost, forgeName: Schema.String, message: Schema.String },
  /** A background read skipped the forge to keep its last 10% of rate limit for what a person asks for. */
  RateLimited: { host: ForgeHost, forgeName: Schema.String, resetAt: Schema.DateTimeUtcFromString },
})
export type PullRequestListProblem = typeof PullRequestListProblem.Type

/** The list's answer: the pull requests, or, when every forge needs a sign-in and nothing could be listed, that state. */
export const PullRequestListOutput = Schema.TaggedUnion({
  Listed: {
    /** In merge-readiness order (`sortPullRequests` re-sorts them another way). */
    entries: Schema.Array(PullRequestListEntry),
    repositories: Schema.Array(RepositoryInScope),
    problems: Schema.Array(PullRequestListProblem),
    /** How many pull requests the forges matched, beyond this answer; the server's own free-text search is not counted in. */
    totalCount: Schema.Int,
    /** More pull requests match than this answer holds: call again with `cursor`. */
    hasMore: Schema.Boolean,
    cursor: Schema.NullOr(PullRequestListCursor),
    /** Each forge's rate limit after this answer. */
    rateLimits: Schema.Array(ForgeRateLimit),
    /** When the forges were read: answers are shared for 30 seconds. */
    fetchedAt: Schema.DateTimeUtcFromString,
  },
  /** Nothing could be listed because every forge in scope needs a sign-in (or its CLI): show "run `gh auth login`". */
  SignInRequired: { forges: Schema.Array(ForgeSignIn), problems: Schema.Array(PullRequestListProblem) },
})
export type PullRequestListOutput = typeof PullRequestListOutput.Type

/** NOTREcode's project list (`projects.list`) could not be read, so the list has no repositories to cover. */
export class PrCockpitProjectsUnavailable extends Schema.TaggedError<PrCockpitProjectsUnavailable, { readonly brand: unique symbol }>()(
  'PrCockpitProjectsUnavailable',
  { message: Schema.String, hint: Schema.String },
) {}

export const prCockpitPullRequestsList = defineOperation({
  id: 'prCockpit.pullRequests.list',
  kind: 'query',
  description:
    'The PR Cockpit list: pull requests in the repositories of every NOTREcode project (each origin remote, and the parent of a fork), filtered by state, involvement, project, draft, review, checks and free text, with per-repository problems and a sign-in state when the forge CLI has no login. Answers are shared for 30 seconds. Read-only.',
  input: PullRequestListInput,
  output: PullRequestListOutput,
  error: PrCockpitProjectsUnavailable,
})
