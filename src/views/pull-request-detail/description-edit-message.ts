import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { PullRequestTextEditOutput } from '../../contracts/pull-request-text-edit-contract.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'

export const DescriptionMessage = UiSchema.TaggedEnum({
  ClickedEdit: { pullRequest: PullRequestTarget },
  Typed: { pullRequest: PullRequestTarget, text: Schema.String },
  SelectedMode: { pullRequest: PullRequestTarget, mode: Schema.Literals(['write', 'preview']) },
  Submitted: { pullRequest: PullRequestTarget },
  Cancelled: { pullRequest: PullRequestTarget },
  ClickedTask: { pullRequest: PullRequestTarget, markerOffset: Schema.Finite, checked: Schema.Boolean },
  SucceededEdit: {
    pullRequest: PullRequestTarget,
    writeId: Schema.Int,
    body: Schema.String,
    expectedBody: Schema.String,
    output: PullRequestTextEditOutput,
  },
  FailedEdit: {
    pullRequest: PullRequestTarget,
    writeId: Schema.Int,
    body: Schema.String,
    expectedBody: Schema.String,
    message: Schema.String,
  },
})
export type DescriptionMessage = typeof DescriptionMessage.Type

export type DescriptionWriteAnswer =
  | { readonly _tag: 'Done' }
  | { readonly _tag: 'ChangedOnForge'; readonly current: string }
  | { readonly _tag: 'Failed'; readonly reason: string }

export const descriptionWriteAnswerOf = (message: Extract<DescriptionMessage, { readonly _tag: 'SucceededEdit' | 'FailedEdit' }>): DescriptionWriteAnswer => {
  if (message._tag === 'FailedEdit') {
    return { _tag: 'Failed', reason: message.message }
  }
  const { output } = message
  switch (output._tag) {
    case 'Done':
      return { _tag: 'Done' }
    case 'ChangedOnForge':
      return { _tag: 'ChangedOnForge', current: output.current }
    case 'NotPermitted':
    case 'Blocked':
    case 'NotFound':
    case 'UnsupportedHost':
      return { _tag: 'Failed', reason: output.message }
    case 'SignInRequired':
      return { _tag: 'Failed', reason: `${output.message} ${output.hint}` }
    case 'ForgeRequestFailed':
      return { _tag: 'Failed', reason: `${output.forgeName}: ${output.message}` }
  }
}
