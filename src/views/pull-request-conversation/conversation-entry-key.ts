import type { ConversationEntry, PullRequestActivity } from '../../domain/pull-request-activity.ts'
import type { PullRequestReviewWrite } from '../../domain/pull-request-review.ts'
import { conversationEntriesOf } from '../../domain/pull-request-activity.ts'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { reviewFieldKey } from '../pull-request-review/pull-request-review-message.ts'
import type { ReviewField } from '../pull-request-review/pull-request-review-message.ts'
import type { PullRequestReviewState } from '../pull-request-review/pull-request-review-state.ts'
import { threadCommentsOf } from '../pull-request-review/pull-request-review-state.ts'
import { reactionTaskKey, resolveTaskKey, threadCommentsTaskKey } from '../pull-request-review/review-task-keys.ts'
import type { ReactorsState } from '../pull-request-reactors/reactor-state.ts'
import { reactorsEntryKey } from '../pull-request-reactors/reactor-state.ts'
import type { ReviewContext } from '../pull-request-review/review-context.ts'

const entriesByActivity = new WeakMap<PullRequestActivity, ReadonlyArray<ConversationEntry>>()

export const cachedConversationEntries = (activity: PullRequestActivity): ReadonlyArray<ConversationEntry> => {
  const held = entriesByActivity.get(activity)
  if (held !== undefined) {
    return held
  }
  const entries = conversationEntriesOf(activity)
  entriesByActivity.set(activity, entries)
  return entries
}

export const conversationEntryKeyOf = (entry: ConversationEntry): string => {
  switch (entry._tag) {
    case 'Comment':
      return `comment:${entry.comment.id}`
    case 'Review':
      return `review:${entry.review.id}`
    case 'Thread':
      return `thread:${entry.thread.id}`
  }
}

const entryIdsOf = (entry: ConversationEntry, review: PullRequestReviewState): ReadonlyArray<string> => {
  switch (entry._tag) {
    case 'Comment':
      return [entry.comment.id]
    case 'Review':
      return [entry.review.id]
    case 'Thread': {
      const comments = threadCommentsOf(entry.thread, review).comments
      return [entry.thread.id, ...comments.map(comment => comment.id)]
    }
  }
}

const fieldTouchesEntry = (field: ReviewField, entry: ConversationEntry, ids: ReadonlyArray<string>): boolean => {
  switch (field._tag) {
    case 'Reply':
      return entry._tag === 'Thread' && field.threadId === entry.thread.id
    case 'Edit':
      return ids.includes(field.commentId)
    case 'Comment':
    case 'Summary':
    case 'Line':
    case 'Description':
      return false
  }
}

const writeTouchesEntry = (write: PullRequestReviewWrite, entry: ConversationEntry, ids: ReadonlyArray<string>): boolean => {
  switch (write._tag) {
    case 'Reply':
      return entry._tag === 'Thread' && write.threadId === entry.thread.id
    case 'EditComment':
      return ids.includes(write.commentId)
    case 'SetThreadResolved':
      return entry._tag === 'Thread' && write.threadId === entry.thread.id
    case 'SetReaction':
      return write.subjectId !== null && ids.includes(write.subjectId)
    case 'Comment':
    case 'SetReviewerRequested':
    case 'SubmitReview':
      return false
  }
}

const taskTouchesEntry = (key: string, entry: ConversationEntry, ids: ReadonlyArray<string>): boolean => {
  if (entry._tag === 'Thread') {
    const threadId = entry.thread.id
    if (key === resolveTaskKey(threadId) || key === threadCommentsTaskKey(threadId) || key === reviewFieldKey({ _tag: 'Reply', threadId })) {
      return true
    }
  }
  return ids.some(
    id =>
      key === reactionTaskKey(id) ||
      key === reviewFieldKey({ _tag: 'Edit', commentId: id, place: 'conversation' }) ||
      key === reviewFieldKey({ _tag: 'Edit', commentId: id, place: 'thread' }),
  )
}

export const conversationEntryDependencyKey = (entry: ConversationEntry, review: PullRequestReviewState, reactors: ReactorsState): string => {
  const ids = entryIdsOf(entry, review)
  const texts = review.drafts.texts.filter(({ field }) => fieldTouchesEntry(field, entry, ids))
  const closedTexts = review.drafts.closedTexts.filter(({ field }) => fieldTouchesEntry(field, entry, ids))
  const unanswered = review.drafts.unanswered.filter(write => writeTouchesEntry(write, entry, ids))
  const tasks = review.tasks.filter(task => taskTouchesEntry(task.key, entry, ids))
  const thread =
    entry._tag === 'Thread'
      ? [
          review.threadFolds[entry.thread.id] ?? null,
          review.heldReplies.includes(entry.thread.id),
          review.laterComments[entry.thread.id] ?? null,
          review.threadReadings[entry.thread.id] ?? null,
        ]
      : null
  return JSON.stringify([texts, closedTexts, unanswered, tasks, thread, reactorsEntryKey(reactors, ids), writingOfEntry(entry, review, ids)])
}

const writingOfEntry = (entry: ConversationEntry, review: PullRequestReviewState, ids: ReadonlyArray<string>): ReadonlyArray<readonly [string, unknown]> => {
  const keys = [
    ...(entry._tag === 'Thread' ? [reviewFieldKey({ _tag: 'Reply', threadId: entry.thread.id })] : []),
    ...ids.flatMap(id => [
      reviewFieldKey({ _tag: 'Edit', commentId: id, place: 'conversation' }),
      reviewFieldKey({ _tag: 'Edit', commentId: id, place: 'thread' }),
    ]),
  ]
  return keys.flatMap(key => (Object.hasOwn(review.writing, key) ? [[key, review.writing[key]] as const] : []))
}

export const sharedEntryContextKey = (context: ReviewContext): string =>
  JSON.stringify({
    newestHeadSha: context.newestHeadSha,
    pullRequest: pullRequestTargetKey(context.pullRequest),
    pullRequestUrl: context.pullRequestUrl,
    permissions: context.permissions,
    nowMillis: context.nowMillis,
    handoffView: context.handoffView,
    restored: context.review.restored,
    fieldToFocusOnClose: context.review.fieldToFocusOnClose,
    dialog: context.review.dialog,
    reactionPicker: context.review.reactionPicker,
    handedOff: context.review.handedOff,
    choosingLines: context.review.choosingLines,
    writingPeople: context.writingPeople ?? [],
  })
