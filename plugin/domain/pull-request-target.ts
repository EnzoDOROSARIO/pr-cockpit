import { Schema } from 'effect'
import { ForgeHost, repositorySlug } from './forge-repository.ts'
import type { RepositoryRef } from './forge-repository.ts'
import { PullRequestNumber } from './pull-request.ts'

/**
 * Which pull request a view or an operation means, as text a panel's params and an operation's input both carry:
 * `github.com` + `octo-org/octo-repo` + `7`. Like every module under plugin/domain/, it imports from `effect` only what
 * the NOTREcode page lends a prebuilt island, so the views read it too.
 */

/** `owner/name`: a repository on one host, as a forge and a person write it (`octo-org/octo-repo`). */
export const RepositorySlug = Schema.String.check(Schema.isPattern(/^[^/\s]+\/[^/\s]+$/u)).annotate({ description: 'owner/name, such as octo-org/octo-repo' })
export type RepositorySlug = typeof RepositorySlug.Type

/** One pull request on a forge: its host, its repository as `owner/name`, and its number. */
export const PullRequestTarget = Schema.Struct({
  host: ForgeHost,
  repository: RepositorySlug,
  number: PullRequestNumber,
})
export type PullRequestTarget = typeof PullRequestTarget.Type

/** The pull request target of a list entry (or a detail): its host, `owner/name` and number. */
export const pullRequestTargetOf = (pullRequest: { readonly repository: RepositoryRef; readonly number: PullRequestNumber }): PullRequestTarget => ({
  host: pullRequest.repository.host,
  repository: repositorySlug(pullRequest.repository),
  number: pullRequest.number,
})

/** The repository a target names, split into owner and name (the slug's check guarantees both). */
export const repositoryOfTarget = (target: PullRequestTarget): RepositoryRef => {
  const [owner = '', name = ''] = target.repository.split('/')
  return { host: target.host, owner, name }
}

/**
 * A pull request's identity among every repository's pull requests: `host/owner/name#number`, case-folded, so two
 * spellings of one repository are one pull request. It keys a list row and makes the Pull request panel one per PR.
 */
export const pullRequestTargetKey = (target: PullRequestTarget): string => `${target.host}/${target.repository}#${target.number}`.toLowerCase()

/** Whether two targets name the same pull request, whatever case each repository was written in. */
export const samePullRequestTarget = (left: PullRequestTarget, right: PullRequestTarget): boolean => pullRequestTargetKey(left) === pullRequestTargetKey(right)
