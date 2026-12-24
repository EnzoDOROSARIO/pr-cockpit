import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { PullRequestImageMediaType, PullRequestImageRef } from '../domain/pull-request-image.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { pullRequestReadFailures } from './pull-request-read-outcomes.ts'

export const PullRequestImageInput = Schema.Struct({ pullRequest: PullRequestTarget, ...PullRequestImageRef.fields })
export type PullRequestImageInput = typeof PullRequestImageInput.Type

export const PullRequestImageOutput = Schema.TaggedUnion({
  Found: { mediaType: PullRequestImageMediaType, bytes: Schema.Uint8ArrayFromBase64 },
  Unavailable: {},
  ...pullRequestReadFailures,
})
export type PullRequestImageOutput = typeof PullRequestImageOutput.Type

export const prCockpitPullRequestsImage = defineOperation({
  id: 'prCockpit.pullRequests.image',
  kind: 'query',
  description:
    'One image shown in the description, a comment, a review or a review comment of a pull request, for the PR Cockpit Pull request panel, whose page may load no other server’s images. The address only says which image of that text is meant: the forge’s own rendering of the text says where it is downloaded from, without credentials, from a closed list of servers. Unavailable when the text shows no such image or it is refused; or a sign-in, not-found or forge failure outcome. Read-only.',
  input: PullRequestImageInput,
  output: PullRequestImageOutput,
})
