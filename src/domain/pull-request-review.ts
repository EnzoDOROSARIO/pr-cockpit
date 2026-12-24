import { Schema } from 'effect'
import { pullRequestWriteResults } from './pull-request-action.ts'
import { DiffSide, ReactionContent, ReviewVerdict } from './pull-request-activity.ts'
import type { ReviewPermissions } from './pull-request-activity.ts'
import { ReviewerKind } from './pull-request-detail.ts'

export const COMMENT_MAX_LENGTH = 65_536

const isWritten = Schema.makeFilter((text: string) => text.trim() !== '' || 'expected some text')

export const CommentBody = Schema.String.check(isWritten, Schema.isMaxLength(COMMENT_MAX_LENGTH))

export const isCommentBody = Schema.is(CommentBody)

export const DiffLineRef = Schema.Struct({
  side: DiffSide,
  line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
})
export type DiffLineRef = typeof DiffLineRef.Type

/** Where an inline comment sits: one line of a file's diff, or the lines from `start` to `end`. */
export const ReviewAnchor = Schema.Struct({
  path: Schema.NonEmptyString,
  start: Schema.NullOr(DiffLineRef),
  end: DiffLineRef,
})
export type ReviewAnchor = typeof ReviewAnchor.Type

export const reviewAnchorKey = (anchor: ReviewAnchor): string =>
  JSON.stringify([anchor.path, anchor.start === null ? null : [anchor.start.side, anchor.start.line], anchor.end.side, anchor.end.line])

export const DraftReviewComment = Schema.Struct({ anchor: ReviewAnchor, body: CommentBody })
export type DraftReviewComment = typeof DraftReviewComment.Type

/** GitHub answers 500 to a review holding two comments on the same lines. */
const isOnePerAnchor = Schema.makeFilter(
  (comments: ReadonlyArray<DraftReviewComment>) =>
    new Set(comments.map(comment => reviewAnchorKey(comment.anchor))).size === comments.length || 'expected one comment per place in the diff',
)

export const ReviewerRef = Schema.Struct({ login: Schema.NonEmptyString, kind: ReviewerKind })
export type ReviewerRef = typeof ReviewerRef.Type

export const PullRequestReviewWrite = Schema.TaggedUnion({
  Comment: { body: CommentBody },
  Reply: { threadId: Schema.NonEmptyString, body: CommentBody },
  EditComment: { commentId: Schema.NonEmptyString, place: Schema.Literals(['conversation', 'thread']), body: CommentBody },
  SetThreadResolved: { threadId: Schema.NonEmptyString, resolved: Schema.Boolean },
  SetReaction: {
    subjectId: Schema.NullOr(Schema.NonEmptyString).annotate({ description: 'The comment or review reacted to; null for the pull request’s description.' }),
    content: ReactionContent,
    reacted: Schema.Boolean,
  },
  SetReviewerRequested: { reviewer: ReviewerRef, requested: Schema.Boolean },
  SubmitReview: {
    verdict: ReviewVerdict,
    body: Schema.String.check(Schema.isMaxLength(COMMENT_MAX_LENGTH)),
    comments: Schema.Array(DraftReviewComment).check(isOnePerAnchor),
    expectedHeadSha: Schema.NonEmptyString.annotate({ description: 'The head commit the person reviewed; the review is refused when the head moved.' }),
  },
})
export type PullRequestReviewWrite = typeof PullRequestReviewWrite.Type
export type ReviewSubmission = Extract<PullRequestReviewWrite, { readonly _tag: 'SubmitReview' }>

/** What a write to a pull request's review can come to. */
export const pullRequestReviewResults = {
  ...pullRequestWriteResults,
  /** Written, but into a review the person has not submitted on the forge: nobody else sees it until they do. */
  HeldInPendingReview: {},
  /** Sent, and the forge never said whether it took it. */
  Unconfirmed: { message: Schema.String },
}

export const PullRequestReviewResult = Schema.TaggedUnion(pullRequestReviewResults)
export type PullRequestReviewResult = typeof PullRequestReviewResult.Type

/** Whether a review says anything: only an approval may be sent without a word. */
export const isReviewWorthSending = (review: Pick<ReviewSubmission, 'verdict' | 'body'> & { readonly comments: ReadonlyArray<unknown> }): boolean =>
  review.verdict === 'approve' || review.body.trim() !== '' || (review.verdict === 'comment' && review.comments.length > 0)

export const ReviewerCandidate = Schema.Struct({
  ...ReviewerRef.fields,
  name: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
  isRequested: Schema.Boolean,
})
export type ReviewerCandidate = typeof ReviewerCandidate.Type

export const ReviewerCandidates = Schema.Struct({
  candidates: Schema.Array(ReviewerCandidate),
  /** More people match than are listed: narrow the search. */
  truncated: Schema.Boolean,
})
export type ReviewerCandidates = typeof ReviewerCandidates.Type

/**
 * Why the viewer may not send this write, in words for them, or `null`. Every forge strategy asks it before writing.
 * The forge alone knows whether one thread or one comment is theirs to change, and answers that itself.
 */
export const pullRequestReviewWriteRefusal = (
  write: PullRequestReviewWrite,
  context: { readonly permissions: ReviewPermissions; readonly forgeName: string; readonly number: number },
): string | null => {
  const { permissions, forgeName, number } = context
  if (write._tag === 'SetReviewerRequested') {
    return permissions.requestReviewers ? null : `Your ${forgeName} permissions do not let you choose the reviewers of #${number}.`
  }
  if (write._tag === 'SetThreadResolved') {
    return null
  }
  if (!permissions.comment) {
    return `${forgeName} does not let you comment on #${number}: its conversation is locked, or its repository is archived.`
  }
  if (write._tag !== 'SubmitReview') {
    return null
  }
  if (!permissions.verdicts.includes(write.verdict)) {
    return `${forgeName} lets nobody ${write.verdict === 'approve' ? 'approve' : 'request changes on'} their own pull request.`
  }
  return isReviewWorthSending(write) ? null : 'Write a summary first: this review says nothing yet.'
}
