import type { PullRequestReviewWrite } from '../../domain/pull-request-review.ts'
import { reviewFieldKey } from './pull-request-review-message.ts'

/** One thing at a time is asked of the forge per key: a field's own key for what is written in it. */

export const resolveTaskKey = (threadId: string) => `resolve:${threadId}`
export const reactionTaskKey = (subjectId: string | null) => `reaction:${subjectId ?? 'description'}`
export const reviewerTaskKey = (reviewer: { readonly kind: string; readonly login: string }) => `reviewer:${reviewer.kind}:${reviewer.login}`
export const threadCommentsTaskKey = (threadId: string) => `comments:${threadId}`

export const writeTaskKey = (write: PullRequestReviewWrite): string => {
  switch (write._tag) {
    case 'Comment':
      return reviewFieldKey({ _tag: 'Comment' })
    case 'SubmitReview':
      return reviewFieldKey({ _tag: 'Summary' })
    case 'Reply':
      return reviewFieldKey({ _tag: 'Reply', threadId: write.threadId })
    case 'EditComment':
      return reviewFieldKey({ _tag: 'Edit', commentId: write.commentId, place: write.place })
    case 'SetThreadResolved':
      return resolveTaskKey(write.threadId)
    case 'SetReaction':
      return reactionTaskKey(write.subjectId)
    case 'SetReviewerRequested':
      return reviewerTaskKey(write.reviewer)
  }
}
