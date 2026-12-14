import { DateTime } from 'effect'
import { ForgeHost, RepositoryRef } from '../domain/forge-repository.ts'
import { PullRequestCheck } from '../domain/pull-request-checks.ts'
import { PullRequestDetail } from '../domain/pull-request-detail.ts'
import { PullRequestTarget, pullRequestTargetOf } from '../domain/pull-request-target.ts'
import { PullRequestListEntry, PullRequestNumber } from '../domain/pull-request.ts'

/**
 * Pull request test data for the server's and the views' tests: valid list entries, details, targets and checks built
 * through the domain Schemas, with only what a test cares about overridden.
 */

/** `github.com/octo-org/octo-repo` unless a test names another repository. */
export const makeRepositoryRef = (overrides: Partial<{ host: string; owner: string; name: string }> = {}): RepositoryRef =>
  RepositoryRef.make({
    host: ForgeHost.make(overrides.host ?? 'github.com'),
    owner: overrides.owner ?? 'octo-org',
    name: overrides.name ?? 'octo-repo',
  })

/** What a test may override on a list entry: dates as ISO strings, the number as a plain number. */
export type PullRequestListEntryOverrides = Partial<Omit<PullRequestListEntry, 'number' | 'createdAt' | 'updatedAt'>> & {
  readonly number?: number
  readonly createdAt?: string
  readonly updatedAt?: string
}

/** An open, mergeable, unreviewed pull request with no checks, opened by someone else in `octo-org/octo-repo`. */
export const makePullRequestListEntry = (overrides: PullRequestListEntryOverrides = {}): PullRequestListEntry => {
  const { number = 1, createdAt = '2026-12-01T09:00:00Z', updatedAt = createdAt, ...fields } = overrides
  const repository = fields.repository ?? makeRepositoryRef()
  return PullRequestListEntry.make({
    repository,
    number: PullRequestNumber.make(number),
    title: `Pull request ${number}`,
    url: `https://${repository.host}/${repository.owner}/${repository.name}/pull/${number}`,
    state: 'open',
    isDraft: false,
    author: { login: 'someone-else', avatarUrl: 'https://avatars.example/someone-else' },
    headBranch: `feature-${number}`,
    baseBranch: 'main',
    labels: [],
    checksState: 'none',
    reviewDecision: 'none',
    mergeability: 'mergeable',
    changeSize: null,
    involvement: 'other',
    ...fields,
    createdAt: DateTime.makeUnsafe(createdAt),
    updatedAt: DateTime.makeUnsafe(updatedAt),
  })
}

/** What a test may override on a detail: a list entry's overrides, and the detail's own fields with dates as ISO strings. */
export type PullRequestDetailOverrides = PullRequestListEntryOverrides &
  Partial<Omit<PullRequestDetail, keyof PullRequestListEntry | 'mergedAt' | 'closedAt'>> & {
    readonly mergedAt?: string | null
    readonly closedAt?: string | null
  }

/**
 * The detail of `makePullRequestListEntry`'s pull request: no description, reviewer, comment or label, one commit, a
 * clean merge the viewer may run (squash or rebase, squash by default), and the viewer may mark it ready, close and reopen it.
 */
export const makePullRequestDetail = (overrides: PullRequestDetailOverrides = {}): PullRequestDetail => {
  const { mergedAt = null, closedAt = null, body = '', reviewers = [], commentCount = 0, commitCount = 1, merge, ...entryOverrides } = overrides
  const { headSha = 'f3c2a1b0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4', isCrossRepository = false, headRepositoryOwner, ...rest } = entryOverrides
  const entry = makePullRequestListEntry(rest)
  return PullRequestDetail.make({
    ...entry,
    body,
    reviewers,
    commentCount,
    commitCount,
    headSha,
    isCrossRepository,
    headRepositoryOwner: headRepositoryOwner === undefined ? entry.repository.owner : headRepositoryOwner,
    mergedAt: mergedAt === null ? null : DateTime.makeUnsafe(mergedAt),
    closedAt: closedAt === null ? null : DateTime.makeUnsafe(closedAt),
    merge: merge ?? {
      status: 'clean',
      allowedMergeMethods: ['squash', 'rebase'],
      defaultMergeMethod: 'squash',
      viewerPermissions: ['merge', 'ready', 'close', 'reopen'],
    },
  })
}

/** The target of `octo-org/octo-repo#number` (`#1` unless a test says otherwise) on github.com. */
export const makePullRequestTarget = (number = 1): PullRequestTarget =>
  PullRequestTarget.make(pullRequestTargetOf({ repository: makeRepositoryRef(), number: PullRequestNumber.make(number) }))

/** What a test may override on a check: its times as ISO strings. */
export type PullRequestCheckOverrides = Partial<Omit<PullRequestCheck, 'startedAt' | 'completedAt'>> & {
  readonly startedAt?: string | null
  readonly completedAt?: string | null
}

/** A successful `test` check of the `CI` workflow, with no required flag known, that ran from 10:00 to 10:05. */
export const makePullRequestCheck = (overrides: PullRequestCheckOverrides = {}): PullRequestCheck => {
  const { startedAt = '2026-12-13T10:00:00Z', completedAt = '2026-12-13T10:05:00Z', ...fields } = overrides
  return PullRequestCheck.make({
    name: 'test',
    workflow: 'CI',
    status: 'success',
    detailsUrl: 'https://ci.example/runs/1',
    isRequired: null,
    ...fields,
    startedAt: startedAt === null ? null : DateTime.makeUnsafe(startedAt),
    completedAt: completedAt === null ? null : DateTime.makeUnsafe(completedAt),
  })
}
