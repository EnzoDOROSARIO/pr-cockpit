import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { PullRequestFiles } from '../domain/pull-request-files.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

export const PullRequestFilesOutput = Schema.TaggedUnion({
  Found: {
    files: PullRequestFiles,
    fetchedAt: Schema.DateTimeUtcFromString,
  },
  ...pullRequestReadFailures,
})
export type PullRequestFilesOutput = typeof PullRequestFilesOutput.Type

export const prCockpitPullRequestsFiles = defineOperation({
  id: 'prCockpit.pullRequests.files',
  kind: 'query',
  description:
    'The files one pull request changes for the PR Cockpit Pull request panel: path, status, line counts and unified diff, up to 300 files; or a sign-in, not-found or forge failure outcome. Answers are shared for 60 seconds, or until the pull request is seen to change. Read-only.',
  input: PullRequestTarget,
  output: PullRequestFilesOutput,
})
