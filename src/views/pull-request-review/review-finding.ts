import type { PullRequestActivity } from '../../domain/pull-request-activity.ts'
import type { FindingForPrompt } from '../pull-request-actions/thread-handoff.ts'
import { threadCommentsOf } from './pull-request-review-state.ts'
import type { PullRequestReviewState } from './pull-request-review-state.ts'
import { threadPlaceOf } from './review-thread-view.ts'

/** The thread, comment or review `subjectId` names, as an agent is told about it; `null` once the conversation no longer has it. */
export const findingOf = (activity: PullRequestActivity, review: PullRequestReviewState, subjectId: string): FindingForPrompt | null => {
  const thread = activity.threads.find(({ id }) => id === subjectId)
  if (thread !== undefined) {
    const { comments, nextCommentsCursor } = threadCommentsOf(thread, review)
    return { url: comments[0]?.url ?? null, place: threadPlaceOf(thread), diffHunk: thread.diffHunk, comments, unread: nextCommentsCursor !== null }
  }
  const remark = [...activity.comments, ...activity.reviews].find(({ id }) => id === subjectId)
  return remark === undefined ? null : { url: remark.url, place: null, diffHunk: null, comments: [remark], unread: false }
}
