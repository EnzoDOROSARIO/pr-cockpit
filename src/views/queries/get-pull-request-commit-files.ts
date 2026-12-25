import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import { prCockpitPullRequestsCommitFiles } from '../../contracts/pull-request-commits-contract.ts'
import type { PullRequestCommitFilesInput, PullRequestCommitFilesOutput } from '../../contracts/pull-request-commits-contract.ts'

export class PullRequestCommitFilesUnreadable extends Schema.TaggedError<PullRequestCommitFilesUnreadable, { readonly brand: unique symbol }>()(
  'PullRequestCommitFilesUnreadable',
  { message: Schema.String },
) {}

export const readPullRequestCommitFiles = Effect.fn('readPullRequestCommitFiles')(function* (input: PullRequestCommitFilesInput) {
  const client = yield* KernelClient
  const answer: PullRequestCommitFilesOutput = yield* client
    .invoke(prCockpitPullRequestsCommitFiles, input)
    .pipe(Effect.mapError(error => new PullRequestCommitFilesUnreadable({ message: explainError(error).text })))
  return answer
})
