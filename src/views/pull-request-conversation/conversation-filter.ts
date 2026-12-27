import type { ConversationEntry } from '../../domain/pull-request-activity.ts'
import type { HandoffView } from '../pull-request-handoff/handoff-state.ts'
import type { ReviewDrafts, ReviewField } from '../pull-request-review/pull-request-review-message.ts'
import type { PullRequestReviewState } from '../pull-request-review/pull-request-review-state.ts'
import { threadCommentsOf } from '../pull-request-review/pull-request-review-state.ts'
import type { ConversationFilters, ConversationOrder } from './conversation-choice.ts'

export interface ConversationHiddenCounts {
  readonly total: number
  readonly bots: number
  readonly resolved: number
}

export interface FilteredConversation {
  readonly entries: ReadonlyArray<ConversationEntry>
  readonly hidden: ConversationHiddenCounts
}

export interface ConversationFilterOptions {
  readonly filters: ConversationFilters
  readonly showAll: boolean
  readonly revealed: ReadonlyArray<string>
  readonly touchedHere: ReadonlyArray<string>
  readonly review: PullRequestReviewState
  readonly handoffView: HandoffView | null
}

export const conversationEntryIdOf = (entry: ConversationEntry): string => {
  switch (entry._tag) {
    case 'Comment':
      return entry.comment.id
    case 'Review':
      return entry.review.id
    case 'Thread':
      return entry.thread.id
  }
}

const isBotAuthor = (author: { readonly isApp?: boolean } | null): boolean => author?.isApp === true

const botMatches = (entry: ConversationEntry, review: PullRequestReviewState): boolean => {
  switch (entry._tag) {
    case 'Comment':
      return isBotAuthor(entry.comment.author)
    case 'Review':
      return isBotAuthor(entry.review.author) && entry.review.state !== 'approved' && entry.review.state !== 'changes-requested'
    case 'Thread': {
      const { comments, nextCommentsCursor } = threadCommentsOf(entry.thread, review)
      return nextCommentsCursor === null && comments.length > 0 && comments.every(comment => isBotAuthor(comment.author))
    }
  }
}

const resolvedMatches = (entry: ConversationEntry): boolean => {
  switch (entry._tag) {
    case 'Comment':
      return false
    case 'Review':
      return entry.review.state === 'dismissed'
    case 'Thread':
      return entry.thread.isResolved
  }
}

const fieldIsBeingWritten = (field: ReviewField, entry: ConversationEntry, commentIds: ReadonlyArray<string>): boolean => {
  switch (field._tag) {
    case 'Reply':
      return entry._tag === 'Thread' && field.threadId === entry.thread.id
    case 'Edit':
      return entry._tag === 'Thread' ? commentIds.includes(field.commentId) : field.commentId === conversationEntryIdOf(entry)
    case 'Comment':
    case 'Summary':
    case 'Line':
    case 'Description':
      return false
  }
}

const writeHasNoAnswer = (drafts: ReviewDrafts, entry: ConversationEntry, commentIds: ReadonlyArray<string>): boolean =>
  drafts.unanswered.some(write => {
    switch (write._tag) {
      case 'Reply':
        return entry._tag === 'Thread' && write.threadId === entry.thread.id
      case 'EditComment':
        return entry._tag === 'Thread' ? commentIds.includes(write.commentId) : write.commentId === conversationEntryIdOf(entry)
      case 'SetThreadResolved':
        return entry._tag === 'Thread' && write.threadId === entry.thread.id
      case 'SetReaction':
        return entry._tag === 'Thread' ? write.subjectId !== null && commentIds.includes(write.subjectId) : write.subjectId === conversationEntryIdOf(entry)
      case 'Comment':
      case 'SubmitReview':
      case 'SetReviewerRequested':
        return false
      default:
        return false
    }
  })

const taskTouchesEntry = (taskKeys: ReadonlySet<string>, entry: ConversationEntry, commentIds: ReadonlyArray<string>): boolean => {
  const id = conversationEntryIdOf(entry)
  const direct = taskKeys.has(`reaction:${id}`) || taskKeys.has(`edit:${id}`)
  if (entry._tag !== 'Thread') {
    return direct
  }
  return (
    taskKeys.has(`resolve:${entry.thread.id}`) ||
    taskKeys.has(`reply:${entry.thread.id}`) ||
    commentIds.some(commentId => taskKeys.has(`reaction:${commentId}`) || taskKeys.has(`edit:${commentId}`))
  )
}

const handoffShownOn = (id: string, review: PullRequestReviewState, handoffView: HandoffView | null): boolean => {
  const subjects = [review.handedOff?.subject ?? null, handoffView?.problem?.subject ?? null]
  return subjects.some(subject => subject !== null && (subject._tag === 'Finding' || subject._tag === 'Discussion') && subject.subjectId === id)
}

const keptAnyway = (
  entry: ConversationEntry,
  options: ConversationFilterOptions,
  commentIds: ReadonlyArray<string>,
  taskKeys: ReadonlySet<string>,
  touchedHere: ReadonlySet<string>,
): boolean => {
  const id = conversationEntryIdOf(entry)
  if (options.review.drafts.texts.some(({ field }) => fieldIsBeingWritten(field, entry, commentIds))) {
    return true
  }
  if (options.review.drafts.closedTexts.some(({ field }) => fieldIsBeingWritten(field, entry, commentIds))) {
    return true
  }
  if (writeHasNoAnswer(options.review.drafts, entry, commentIds)) {
    return true
  }
  if (taskTouchesEntry(taskKeys, entry, commentIds)) {
    return true
  }
  if (handoffShownOn(id, options.review, options.handoffView)) {
    return true
  }
  if (entry._tag === 'Thread') {
    if (options.review.heldReplies.includes(entry.thread.id)) {
      return true
    }
    return touchedHere.has(entry.thread.id) || commentIds.some(commentId => touchedHere.has(commentId))
  }
  return touchedHere.has(id)
}

export const hiddenRemarksSentence = (hidden: ConversationHiddenCounts, showAll: boolean = false): string => {
  const reasons = [...(hidden.bots > 0 ? [`${hidden.bots} from bots`] : []), ...(hidden.resolved > 0 ? [`${hidden.resolved} resolved`] : [])].join(', ')
  const remarks = hidden.total === 1 ? 'remark' : 'remarks'
  return showAll
    ? `Showing ${hidden.total} ${remarks} your filter hides: ${reasons}.`
    : `${hidden.total} ${remarks} ${hidden.total === 1 ? 'is' : 'are'} hidden: ${reasons}.`
}

export const orderConversationEntries = (entries: ReadonlyArray<ConversationEntry>, order: ConversationOrder): ReadonlyArray<ConversationEntry> =>
  order === 'newest' ? entries.toReversed() : entries

export const filterConversationEntries = (entries: ReadonlyArray<ConversationEntry>, options: ConversationFilterOptions): FilteredConversation => {
  const revealed = new Set(options.revealed)
  const touchedHere = new Set(options.touchedHere)
  const taskKeys = new Set(options.review.tasks.map(task => task.key))
  const shown: Array<ConversationEntry> = []
  let bots = 0
  let resolved = 0
  let total = 0
  for (const entry of entries) {
    const commentIds = entry._tag === 'Thread' ? threadCommentsOf(entry.thread, options.review).comments.map(comment => comment.id) : []
    const fromBots = options.filters.bots === true && botMatches(entry, options.review)
    const fromResolved = options.filters.resolved === true && resolvedMatches(entry)
    const hiddenByChoice =
      (fromBots || fromResolved) && !keptAnyway(entry, options, commentIds, taskKeys, touchedHere) && !revealed.has(conversationEntryIdOf(entry))
    if (hiddenByChoice) {
      total += 1
      if (fromBots) {
        bots += 1
      } else {
        resolved += 1
      }
    }
    if (!hiddenByChoice || options.showAll) {
      shown.push(entry)
    }
  }
  return { entries: shown, hidden: { total, bots, resolved } }
}
