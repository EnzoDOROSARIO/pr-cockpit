import { Schema } from 'effect'
import type { PullRequestLabelCandidate, PullRequestLabelCandidates } from '../../domain/pull-request-labels.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { GitHubRestRequest } from './github-port.ts'

export const GITHUB_LABEL_CANDIDATES_QUERY = `query PrCockpitLabelCandidates($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    labels(first: 100, orderBy: {field: NAME, direction: ASC}) {
      pageInfo { hasNextPage }
      nodes { name color description }
    }
    pullRequest(number: $number) {
      labels(first: 100) { nodes { name color } }
    }
  }
}`

const GitHubLabelCandidateNode = Schema.Struct({
  name: Schema.String,
  color: Schema.String,
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
})

const GitHubAppliedLabelNode = Schema.Struct({
  name: Schema.String,
  color: Schema.optionalKey(Schema.String),
})

const GitHubLabelCandidatesRepository = Schema.Struct({
  labels: Schema.NullOr(
    Schema.Struct({
      pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
      nodes: Schema.Array(Schema.NullOr(GitHubLabelCandidateNode)),
    }),
  ),
  pullRequest: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        labels: Schema.NullOr(
          Schema.Struct({
            nodes: Schema.Array(Schema.NullOr(GitHubAppliedLabelNode)),
          }),
        ),
      }),
    ),
  ),
})
export type GitHubLabelCandidatesRepository = typeof GitHubLabelCandidatesRepository.Type

export const GitHubLabelCandidatesData = Schema.Struct({
  repository: Schema.NullOr(GitHubLabelCandidatesRepository),
})

/** Keep applied labels removable even when the repository page does not list them. */
export const toPullRequestLabelCandidates = (repository: GitHubLabelCandidatesRepository): PullRequestLabelCandidates => {
  const listed = (repository.labels?.nodes ?? []).flatMap(node =>
    node === null
      ? []
      : [
          {
            name: node.name,
            color: node.color,
            description: node.description ?? null,
          },
        ],
  )
  const listedNames = new Set(listed.map(label => label.name))
  const applied = (repository.pullRequest?.labels?.nodes ?? []).flatMap(node => (node === null ? [] : [node]))
  const missing: Array<PullRequestLabelCandidate> = []
  const seen = new Set<string>()
  for (const label of applied) {
    if (listedNames.has(label.name) || seen.has(label.name)) {
      continue
    }
    seen.add(label.name)
    missing.push({ name: label.name, color: label.color ?? '000000', description: null })
  }
  return {
    labels: [...missing, ...listed],
    hasMore: repository.labels?.pageInfo.hasNextPage === true,
  }
}

export const gitHubAddLabelsRequest = (pullRequest: PullRequestTarget, labels: ReadonlyArray<string>): GitHubRestRequest => ({
  method: 'POST',
  path: `/repos/${pullRequest.repository}/issues/${pullRequest.number}/labels`,
  body: { labels },
})

export const gitHubRemoveLabelRequest = (pullRequest: PullRequestTarget, name: string): GitHubRestRequest => ({
  method: 'DELETE',
  path: `/repos/${pullRequest.repository}/issues/${pullRequest.number}/labels/${encodeURIComponent(name)}`,
})
