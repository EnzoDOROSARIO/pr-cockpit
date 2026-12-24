import { Schema } from 'effect'
import { PullRequestAuthor } from './pull-request.ts'

export const ReactionContent = Schema.Literals(['thumbs-up', 'thumbs-down', 'laugh', 'hooray', 'confused', 'heart', 'rocket', 'eyes'])
export type ReactionContent = typeof ReactionContent.Type

/** One kind of reaction somebody left; a kind nobody left is not listed. */
export const Reaction = Schema.Struct({
  content: ReactionContent,
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  viewerHasReacted: Schema.Boolean,
})
export type Reaction = typeof Reaction.Type

const Remark = Schema.Struct({
  id: Schema.NonEmptyString,
  /** `null` when the account was deleted. */
  author: Schema.NullOr(PullRequestAuthor),
  body: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
  editedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  url: Schema.String,
  /** Somebody hid it on the forge, as spam or as outdated. */
  isHidden: Schema.Boolean,
  reactions: Schema.Array(Reaction),
})

/** What a person wrote: a comment on the pull request, or one of a review thread. */
export const PullRequestComment = Schema.Struct({
  ...Remark.fields,
  /** The viewer wrote it and the forge lets them change it. */
  viewerCanEdit: Schema.Boolean,
})
export type PullRequestComment = typeof PullRequestComment.Type

export const SubmittedReviewState = Schema.Literals(['approved', 'changes-requested', 'commented', 'dismissed'])
export type SubmittedReviewState = typeof SubmittedReviewState.Type

export const SubmittedReview = Schema.Struct({
  ...Remark.fields,
  state: SubmittedReviewState,
  /** The commit it was submitted on; `null` when the forge no longer has it. */
  commitSha: Schema.NullOr(Schema.String),
})
export type SubmittedReview = typeof SubmittedReview.Type

/** The file a diff line belongs to: `old` numbers lines of the base, `new` lines of the head. */
export const DiffSide = Schema.Literals(['old', 'new'])
export type DiffSide = typeof DiffSide.Type

export const ReviewThread = Schema.Struct({
  id: Schema.NonEmptyString,
  path: Schema.NonEmptyString,
  side: DiffSide,
  /** Its last line in the diff as it stands; `null` when it is outdated or on the whole file. */
  line: Schema.NullOr(Schema.Int),
  /** The first line of a thread on several lines. */
  startLine: Schema.NullOr(Schema.Int),
  /** The diff it was written against, ending on its line. */
  diffHunk: Schema.String,
  isResolved: Schema.Boolean,
  isOutdated: Schema.Boolean,
  viewerCanReply: Schema.Boolean,
  /** Whether the viewer may resolve it, or reopen it once it is resolved. */
  viewerCanToggleResolved: Schema.Boolean,
  comments: Schema.Array(PullRequestComment),
  /** Asks for the comments after these; `null` when they are all here. */
  nextCommentsCursor: Schema.NullOr(Schema.String),
})
export type ReviewThread = typeof ReviewThread.Type

export const ReviewThreadCommentsPage = Schema.Struct({
  comments: Schema.Array(PullRequestComment),
  nextCommentsCursor: Schema.NullOr(Schema.String),
})
export type ReviewThreadCommentsPage = typeof ReviewThreadCommentsPage.Type

export const ReviewVerdict = Schema.Literals(['comment', 'approve', 'request-changes'])
export type ReviewVerdict = typeof ReviewVerdict.Type

/** What the forge lets the viewer do in this pull request's review. */
export const ReviewPermissions = Schema.Struct({
  comment: Schema.Boolean,
  verdicts: Schema.Array(ReviewVerdict),
  requestReviewers: Schema.Boolean,
  /** Whether the viewer's approval counts toward the reviews the repository requires. */
  approvalCounts: Schema.Boolean,
})
export type ReviewPermissions = typeof ReviewPermissions.Type

export const PullRequestActivity = Schema.Struct({
  headSha: Schema.String,
  comments: Schema.Array(PullRequestComment),
  reviews: Schema.Array(SubmittedReview),
  threads: Schema.Array(ReviewThread),
  /** The reactions to the pull request's description. */
  reactions: Schema.Array(Reaction),
  permissions: ReviewPermissions,
  /** The forge holds more than PR Cockpit reads. */
  truncated: Schema.Boolean,
})
export type PullRequestActivity = typeof PullRequestActivity.Type

export type ConversationEntry =
  | { readonly _tag: 'Comment'; readonly at: number; readonly comment: PullRequestComment }
  | { readonly _tag: 'Review'; readonly at: number; readonly review: SubmittedReview }
  | { readonly _tag: 'Thread'; readonly at: number; readonly thread: ReviewThread }

/**
 * The conversation, oldest first. A review that only commented and says nothing of its own is left out: its threads
 * stand for it.
 */
export const conversationEntriesOf = (activity: PullRequestActivity): ReadonlyArray<ConversationEntry> => {
  const entries: ReadonlyArray<ConversationEntry> = [
    ...activity.comments.map((comment): ConversationEntry => ({ _tag: 'Comment', at: comment.createdAt.epochMilliseconds, comment })),
    ...activity.reviews.flatMap((review): ReadonlyArray<ConversationEntry> =>
      review.state === 'commented' && review.body.trim() === '' ? [] : [{ _tag: 'Review', at: review.createdAt.epochMilliseconds, review }],
    ),
    ...activity.threads.map((thread): ConversationEntry => ({ _tag: 'Thread', at: thread.comments[0]?.createdAt.epochMilliseconds ?? 0, thread })),
  ]
  return entries.toSorted((left, right) => left.at - right.at)
}

export const unresolvedThreadCount = (activity: PullRequestActivity): number => activity.threads.filter(thread => !thread.isResolved).length
