import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { pullRequestFileViewedResults, PullRequestFileViewedWrite, PullRequestViewedFiles } from '../domain/pull-request-viewed-files.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

export const PullRequestViewedFilesOutput = Schema.TaggedUnion({
  Found: {
    viewedFiles: PullRequestViewedFiles,
    fetchedAt: Schema.DateTimeUtcFromString,
  },
  ...pullRequestReadFailures,
})
export type PullRequestViewedFilesOutput = typeof PullRequestViewedFilesOutput.Type

export const PullRequestViewedFilesInput = Schema.Struct({
  ...PullRequestTarget.fields,
  afterWrite: Schema.Int.annotate({
    description:
      'How many file-mark writes the panel has seen settle. The forge does not use it: it only keeps a read asked after a write was answered from sharing an identical read that left before it.',
  }),
})
export type PullRequestViewedFilesInput = typeof PullRequestViewedFilesInput.Type

export const prCockpitPullRequestsViewedFiles = defineOperation({
  id: 'prCockpit.pullRequests.viewedFiles',
  kind: 'query',
  description:
    'Which files of one pull request are marked as viewed on GitHub for the PR Cockpit Files changed list: the head commit, each file’s state (viewed, unviewed, or changed since viewed) by path, and whether the list stopped before every file; or a sign-in, not-found or forge failure outcome. Read from the forge each time. Read-only. The input’s afterWrite is not used by the forge: it distinguishes a read asked after a mark write settled from one that left before, so the client does not share the older answer.',
  input: PullRequestViewedFilesInput,
  output: PullRequestViewedFilesOutput,
})

export const SetPullRequestFileViewedInput = Schema.Struct({
  pullRequest: PullRequestTarget,
  ...PullRequestFileViewedWrite.fields,
})
export type SetPullRequestFileViewedInput = typeof SetPullRequestFileViewedInput.Type

export const PullRequestFileViewedOutput = Schema.TaggedUnion({
  ...pullRequestFileViewedResults,
  ...pullRequestReadFailures,
})
export type PullRequestFileViewedOutput = typeof PullRequestFileViewedOutput.Type

export const prCockpitPullRequestsSetFileViewed = defineOperation({
  id: 'prCockpit.pullRequests.setFileViewed',
  kind: 'mutation',
  description:
    'Marks or unmarks one file of a pull request as viewed on GitHub for the PR Cockpit Files changed list, as the signed-in person: marking as viewed is pinned to the head commit the person saw (refused when the head moved, and taken back when it moved during the write), and removing the mark needs no head check; says when the forge did not confirm a write. Checks the pull request on a fresh read first. Runs only when the user asked, from a PR Cockpit view; never an agent tool.',
  input: SetPullRequestFileViewedInput,
  output: PullRequestFileViewedOutput,
})
