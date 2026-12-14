import { Schema } from 'effect'
import type { ForgeAction, MergeMethod } from '../../domain/forge-capabilities.ts'
import type { MergeStatus, PullRequestDetail, PullRequestReviewer, ReviewerState } from '../../domain/pull-request-detail.ts'
import { GitHubCommitRollupNode, GitHubSearchPullRequest, toPullRequestListEntry } from './github-pull-request-mapping.ts'
import type { GitHubEntryContext } from './github-pull-request-mapping.ts'

/**
 * GitHub's pull request detail query, its answer as Schemas, and GitHub's rules for turning it into a forge-neutral
 * detail: its review states, its merge states, its repository merge settings and its viewer permissions.
 */

/** The GraphQL query behind the Pull request panel: one pull request with its repository's merge settings. */
export const GITHUB_PULL_REQUEST_DETAIL_QUERY = `query PrCockpitPullRequestDetail($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod viewerPermission
    pullRequest(number: $number) {
      number title url state isDraft body createdAt updatedAt mergedAt closedAt
      additions deletions changedFiles
      headRefName baseRefName headRefOid isCrossRepository
      headRepositoryOwner { login }
      mergeable mergeStateStatus reviewDecision
      viewerCanUpdate viewerCanClose viewerCanReopen
      author { login avatarUrl }
      repository { name owner { login } }
      labels(first: 50) { nodes { name color } }
      latestReviews(first: 50) { nodes { state author { login } } }
      reviewRequests(first: 50) {
        nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { slug organization { login } } } }
      }
      comments { totalCount }
      commits(last: 1) { totalCount nodes { commit { statusCheckRollup { state } } } }
    }
  }
}`

const GitHubMergeMethod = Schema.Literals(['MERGE', 'SQUASH', 'REBASE'])

/** A requested reviewer: a person, bot or mannequin by `login`, a team by `slug` in its organization. */
const GitHubRequestedReviewer = Schema.Struct({
  __typename: Schema.String,
  login: Schema.optionalKey(Schema.String),
  slug: Schema.optionalKey(Schema.String),
  organization: Schema.optionalKey(Schema.Struct({ login: Schema.String })),
})

/** One pull request of a detail answer: a search result's fields and the rest the panel shows. */
const GitHubDetailPullRequest = Schema.Struct({
  ...GitHubSearchPullRequest.fields,
  body: Schema.String,
  mergedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  closedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  headRefOid: Schema.String,
  isCrossRepository: Schema.Boolean,
  headRepositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })),
  mergeStateStatus: Schema.Literals(['BEHIND', 'BLOCKED', 'CLEAN', 'DIRTY', 'DRAFT', 'HAS_HOOKS', 'UNKNOWN', 'UNSTABLE']),
  viewerCanUpdate: Schema.Boolean,
  viewerCanClose: Schema.Boolean,
  viewerCanReopen: Schema.Boolean,
  latestReviews: Schema.NullOr(
    Schema.Struct({
      nodes: Schema.NullOr(
        Schema.Array(
          Schema.NullOr(
            Schema.Struct({
              state: Schema.Literals(['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING']),
              author: Schema.NullOr(Schema.Struct({ login: Schema.String })),
            }),
          ),
        ),
      ),
    }),
  ),
  reviewRequests: Schema.NullOr(
    Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(Schema.Struct({ requestedReviewer: Schema.NullOr(GitHubRequestedReviewer) })))) }),
  ),
  comments: Schema.Struct({ totalCount: Schema.Int }),
  commits: Schema.Struct({
    totalCount: Schema.Int,
    nodes: Schema.NullOr(Schema.Array(Schema.NullOr(GitHubCommitRollupNode))),
  }),
})
type GitHubDetailPullRequest = typeof GitHubDetailPullRequest.Type

/** The repository of a detail answer: its merge settings, the viewer's permission, and the pull request (`null`: none). */
const GitHubDetailRepository = Schema.Struct({
  mergeCommitAllowed: Schema.Boolean,
  squashMergeAllowed: Schema.Boolean,
  rebaseMergeAllowed: Schema.Boolean,
  viewerDefaultMergeMethod: GitHubMergeMethod,
  viewerPermission: Schema.NullOr(Schema.Literals(['ADMIN', 'MAINTAIN', 'WRITE', 'TRIAGE', 'READ'])),
  pullRequest: Schema.NullOr(GitHubDetailPullRequest),
})
type GitHubDetailRepository = typeof GitHubDetailRepository.Type

/** The `data` of a `PrCockpitPullRequestDetail` answer; `repository` is `null` when GitHub shows no such repository. */
export const GitHubPullRequestDetailData = Schema.Struct({ repository: Schema.NullOr(GitHubDetailRepository) })

const mergeMethods = { MERGE: 'merge', SQUASH: 'squash', REBASE: 'rebase' } as const satisfies Record<typeof GitHubMergeMethod.Type, MergeMethod>

/** `HAS_HOOKS` is a clean merge with pre-receive hooks to run; `DIRTY` is a conflict. */
const mergeStatuses = {
  CLEAN: 'clean',
  HAS_HOOKS: 'clean',
  BLOCKED: 'blocked',
  BEHIND: 'behind',
  UNSTABLE: 'unstable',
  DIRTY: 'conflicting',
  DRAFT: 'draft',
  UNKNOWN: 'unknown',
} as const satisfies Record<GitHubDetailPullRequest['mergeStateStatus'], MergeStatus>

/** A review that still says something: a dismissed review is withdrawn, a pending one is the viewer's unsent draft. */
const reviewStates: Readonly<Record<string, ReviewerState>> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes-requested',
  COMMENTED: 'commented',
}

/**
 * Each reviewer once: every pending request first (a request made again after a review is what stands now), teams as
 * `organization/team`, then everyone else's latest review that still stands.
 */
const reviewersOf = (pullRequest: GitHubDetailPullRequest): ReadonlyArray<PullRequestReviewer> => {
  const requested = (pullRequest.reviewRequests?.nodes ?? []).flatMap((request): ReadonlyArray<PullRequestReviewer> => {
    const reviewer = request?.requestedReviewer ?? null
    if (reviewer?.login !== undefined) {
      return [{ login: reviewer.login, kind: 'person', state: 'pending-request' }]
    }
    return reviewer?.slug !== undefined && reviewer.organization !== undefined
      ? [{ login: `${reviewer.organization.login}/${reviewer.slug}`, kind: 'team', state: 'pending-request' }]
      : []
  })
  const requestedLogins = new Set(requested.map(reviewer => reviewer.login.toLowerCase()))
  const reviewed = (pullRequest.latestReviews?.nodes ?? []).flatMap((review): ReadonlyArray<PullRequestReviewer> => {
    const state = review === null ? undefined : reviewStates[review.state]
    const login = review?.author?.login
    return state === undefined || login === undefined || requestedLogins.has(login.toLowerCase()) ? [] : [{ login, kind: 'person', state }]
  })
  return [...requested, ...reviewed]
}

/**
 * What the viewer may do, from GitHub's own answers: merge with write access or more (GitHub's repository rules may
 * still block a given merge), mark ready with `viewerCanUpdate` (the author or a writer), close and reopen with the
 * pull request's own flags.
 */
const viewerPermissionsOf = (repository: GitHubDetailRepository, pullRequest: GitHubDetailPullRequest): ReadonlyArray<ForgeAction> => {
  const permission = repository.viewerPermission
  const canWrite = permission === 'ADMIN' || permission === 'MAINTAIN' || permission === 'WRITE'
  return [
    ...(canWrite ? (['merge'] as const) : []),
    ...(pullRequest.viewerCanUpdate ? (['ready'] as const) : []),
    ...(pullRequest.viewerCanClose ? (['close'] as const) : []),
    ...(pullRequest.viewerCanReopen ? (['reopen'] as const) : []),
  ]
}

const allowedMergeMethodsOf = (repository: GitHubDetailRepository): ReadonlyArray<MergeMethod> => [
  ...(repository.mergeCommitAllowed ? (['merge'] as const) : []),
  ...(repository.squashMergeAllowed ? (['squash'] as const) : []),
  ...(repository.rebaseMergeAllowed ? (['rebase'] as const) : []),
]

/** A detail answer's pull request as a forge-neutral detail: its list entry, then what only the detail has. */
export const toPullRequestDetail = (
  repository: GitHubDetailRepository,
  pullRequest: GitHubDetailPullRequest,
  context: GitHubEntryContext,
): PullRequestDetail => ({
  ...toPullRequestListEntry(pullRequest, context),
  body: pullRequest.body,
  reviewers: reviewersOf(pullRequest),
  commentCount: pullRequest.comments.totalCount,
  commitCount: pullRequest.commits.totalCount,
  headSha: pullRequest.headRefOid,
  isCrossRepository: pullRequest.isCrossRepository,
  headRepositoryOwner: pullRequest.headRepositoryOwner?.login ?? null,
  mergedAt: pullRequest.mergedAt,
  closedAt: pullRequest.closedAt,
  merge: {
    status: mergeStatuses[pullRequest.mergeStateStatus],
    allowedMergeMethods: allowedMergeMethodsOf(repository),
    defaultMergeMethod: mergeMethods[repository.viewerDefaultMergeMethod],
    viewerPermissions: viewerPermissionsOf(repository, pullRequest),
  },
})
