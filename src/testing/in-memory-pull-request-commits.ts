import type { PullRequestCommit, PullRequestCommitFiles, PullRequestCommits } from '../domain/pull-request-commits.ts'
import type { PullRequestFile } from '../domain/pull-request-files.ts'

export interface InMemoryCommit extends PullRequestCommit {
  readonly parentSha?: string | null
  readonly files?: ReadonlyArray<PullRequestFile>
  readonly filesTruncated?: boolean
}

export interface InMemoryPullRequestCommits {
  readonly commits: ReadonlyArray<InMemoryCommit>
  readonly truncated: boolean
}

export const noInMemoryPullRequestCommits: InMemoryPullRequestCommits = { commits: [], truncated: false }

export const readInMemoryPullRequestCommits = (entry: InMemoryPullRequestCommits, headSha: string): PullRequestCommits => ({
  headSha,
  commits: entry.commits.map(({ sha, message, author, committedAt, isMerge }) => ({ sha, message, author, committedAt, isMerge })),
  truncated: entry.truncated,
})

export const readInMemoryPullRequestCommitFiles = (entry: InMemoryPullRequestCommits, sha: string): PullRequestCommitFiles | null => {
  const commit = entry.commits.find(candidate => candidate.sha === sha)
  return commit === undefined
    ? null
    : {
        sha: commit.sha,
        parentSha: commit.parentSha ?? null,
        isMerge: commit.isMerge,
        files: commit.files ?? [],
        truncated: commit.filesTruncated ?? false,
      }
}
