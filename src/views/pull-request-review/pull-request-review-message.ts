import { UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { ReviewThreadCommentsOutput } from '../../contracts/pull-request-activity-contract.ts'
import { PullRequestReviewOutput, ReviewerCandidatesOutput } from '../../contracts/pull-request-review-contracts.ts'
import { QuotedLines } from '../../domain/diff-placement.ts'
import { ReactionContent, ReviewVerdict } from '../../domain/pull-request-activity.ts'
import { DraftReviewComment, PullRequestReviewWrite, ReviewAnchor, reviewAnchorKey, ReviewerRef } from '../../domain/pull-request-review.ts'

/** A place the person writes in. `quote` is what the diff said where the comment was written: it tells whether that changed since. */
export const ReviewField = Schema.TaggedUnion({
  Comment: {},
  Summary: {},
  Reply: { threadId: Schema.NonEmptyString },
  Edit: { commentId: Schema.NonEmptyString, place: Schema.Literals(['conversation', 'thread']) },
  Line: { anchor: ReviewAnchor, quote: QuotedLines },
})
export type ReviewField = typeof ReviewField.Type
export type LineField = Extract<ReviewField, { readonly _tag: 'Line' }>

export const reviewFieldKey = (field: ReviewField): string => {
  switch (field._tag) {
    case 'Comment':
      return 'comment'
    case 'Summary':
      return 'summary'
    case 'Reply':
      return `reply:${field.threadId}`
    case 'Edit':
      return `edit:${field.commentId}`
    case 'Line':
      return `line:${reviewAnchorKey(field.anchor)}`
  }
}

export const FieldText = Schema.Struct({ field: ReviewField, text: Schema.String })
export type FieldText = typeof FieldText.Type

/** An inline comment waiting for the review it will be sent with. */
export const KeptComment = Schema.Struct({ ...DraftReviewComment.fields, quote: QuotedLines })
export type KeptComment = typeof KeptComment.Type

/** What the person wrote and has not sent. */
export const ReviewDrafts = Schema.Struct({
  comments: Schema.Array(KeptComment),
  texts: Schema.Array(FieldText),
  /** Sent, and never answered: the forge may have taken them. Each stays until an answer comes or the person decides. */
  unanswered: Schema.Array(PullRequestReviewWrite).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type ReviewDrafts = typeof ReviewDrafts.Type

/** What someone did to the drafts, from one state to the next. */
export const ReviewDraftsChange = Schema.Struct({ before: ReviewDrafts, after: ReviewDrafts })
export type ReviewDraftsChange = typeof ReviewDraftsChange.Type

export const ReviewDialog = Schema.Literals(['submit', 'reviewers'])
export type ReviewDialog = typeof ReviewDialog.Type

/** Everything the review part of the Pull request panel hears: what the person did, then what its commands answered. */
export const ReviewMessage = UiSchema.TaggedEnum({
  TypedText: { field: ReviewField, text: Schema.String },
  /** `text` is what the field starts with when nothing was typed in it yet. */
  OpenedField: { field: ReviewField, text: Schema.String },
  ClosedField: { field: ReviewField },
  SubmittedField: { field: ReviewField },
  StretchedLines: { from: ReviewAnchor, to: ReviewAnchor, quote: QuotedLines },
  RemovedKeptComment: { anchor: ReviewAnchor },
  ToggledThread: { threadId: Schema.String, open: Schema.Boolean },
  ToggledReactionPicker: { subjectId: Schema.NullOr(Schema.String), open: Schema.Boolean },
  PickedReaction: { subjectId: Schema.NullOr(Schema.String), content: ReactionContent, reacted: Schema.Boolean },
  ClickedSetThreadResolved: { threadId: Schema.String, resolved: Schema.Boolean },
  ClickedMoreThreadComments: { threadId: Schema.String, cursor: Schema.String },
  OpenedDialog: { dialog: ReviewDialog },
  ClosedDialog: {},
  PickedVerdict: { verdict: ReviewVerdict },
  TypedReviewerSearch: { query: Schema.String },
  ClickedSetReviewerRequested: { reviewer: ReviewerRef, requested: Schema.Boolean },
  ClickedLoadNewCommits: {},
  ClickedFixFinding: { subjectId: Schema.String },
  /** Opens the comment being written there, wherever it is folded. */
  ClickedGoToComment: { anchor: ReviewAnchor },
  /** The person checked on the forge whether an unanswered write arrived. */
  ToldWhetherSent: { taskKey: Schema.String, sent: Schema.Boolean },
  RestoredDrafts: { drafts: ReviewDrafts, setAsideAs: Schema.NullOr(Schema.String) },
  SucceededKeepDrafts: { change: ReviewDraftsChange, setAsideAs: Schema.NullOr(Schema.String) },
  FailedKeepDrafts: {},
  ChangedKeptDrafts: { change: ReviewDraftsChange },
  SucceededWriteReview: { write: PullRequestReviewWrite, output: PullRequestReviewOutput },
  FailedWriteReview: { write: PullRequestReviewWrite, message: Schema.String },
  SucceededReadThreadComments: { threadId: Schema.String, cursor: Schema.String, output: ReviewThreadCommentsOutput },
  FailedReadThreadComments: { threadId: Schema.String, cursor: Schema.String, message: Schema.String },
  SucceededFindReviewers: { output: ReviewerCandidatesOutput },
  FailedFindReviewers: { message: Schema.String },
  CompletedFocusField: {},
})
export type ReviewMessage = typeof ReviewMessage.Type
