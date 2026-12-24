import { Schema } from 'effect'
import type { ReviewThreadCommentsOutput } from '../../contracts/pull-request-activity-contract.ts'
import type { PullRequestReviewOutput } from '../../contracts/pull-request-review-contracts.ts'
import { PullRequestComment, ReviewThreadCommentsPage, ReviewVerdict } from '../../domain/pull-request-activity.ts'
import type { PullRequestActivity, ReviewThread } from '../../domain/pull-request-activity.ts'
import { draftStandingIn } from '../../domain/diff-placement.ts'
import type { QuotedLines } from '../../domain/diff-placement.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { isCommentBody, isReviewWorthSending, reviewAnchorKey, ReviewerCandidates } from '../../domain/pull-request-review.ts'
import type { PullRequestReviewWrite, ReviewAnchor, ReviewSubmission } from '../../domain/pull-request-review.ts'
import { PullRequestWriteFailure, writeFailureOf } from '../pull-request-actions/pull-request-action-state.ts'
import { readFailureMessage } from '../queries/read-failure-message.ts'
import { ReviewDialog, ReviewDrafts, reviewFieldKey } from './pull-request-review-message.ts'
import { noReviewDrafts, shownDraftsAfter, storedDraftsAfter } from './review-drafts-change.ts'
import { reactionTaskKey, threadCommentsTaskKey, writeTaskKey } from './review-task-keys.ts'
import type { KeptComment, ReviewField, ReviewMessage } from './pull-request-review-message.ts'

/** Something asked of the forge that has not succeeded: still running, or why it did not. */
export const ReviewTask = Schema.Struct({ key: Schema.String, failure: Schema.NullOr(PullRequestWriteFailure) })
export type ReviewTask = typeof ReviewTask.Type

export const ReviewerSearch = Schema.Struct({
  query: Schema.String,
  searching: Schema.Boolean,
  found: Schema.NullOr(ReviewerCandidates),
  problem: Schema.NullOr(Schema.String),
})
export type ReviewerSearch = typeof ReviewerSearch.Type

/** A long thread's later pages being read: what this reading holds so far, and how many comments it must reach to replace what is shown. */
const ThreadCommentsReading = Schema.Struct({ cursor: Schema.String, comments: Schema.Array(PullRequestComment), atLeast: Schema.Int })

export const PullRequestReviewState = Schema.Struct({
  /** The drafts kept in this browser were read; until then, writing them back would lose them. */
  restored: Schema.Boolean,
  drafts: ReviewDrafts,
  /** The drafts this browser's storage holds, as far as this panel knows. */
  kept: ReviewDrafts,
  /** The browser refused to store the last change to the drafts. */
  keepingRefused: Schema.Boolean,
  /** The storage key under which kept drafts nobody could read were set aside. */
  setAsideAs: Schema.NullOr(Schema.String),
  /** The threads whose reply went into a review the person has not submitted on the forge. */
  heldReplies: Schema.Array(Schema.String),
  /** The field the submit dialog last led to: it takes the focus when the dialog goes. */
  ledTo: Schema.NullOr(Schema.String),
  tasks: Schema.Array(ReviewTask),
  verdict: Schema.NullOr(ReviewVerdict),
  dialog: Schema.NullOr(ReviewDialog),
  /** What the person opened (`true`) or folded (`false`); every other thread shows until it is resolved. */
  threadFolds: Schema.Record(Schema.String, Schema.Boolean),
  /** The task key of the reactions whose picker is open. */
  reactionPicker: Schema.NullOr(Schema.String),
  /** What was read of long threads past the comments their first answer holds, by thread. */
  laterComments: Schema.Record(Schema.String, ReviewThreadCommentsPage),
  threadReadings: Schema.Record(Schema.String, ThreadCommentsReading),
  reviewerSearch: ReviewerSearch,
  handedOff: Schema.NullOr(Schema.Struct({ subjectId: Schema.String, threadTitle: Schema.NullOr(Schema.String), unread: Schema.Boolean })),
})
export type PullRequestReviewState = typeof PullRequestReviewState.Type

const idleReviewerSearch: ReviewerSearch = { query: '', searching: false, found: null, problem: null }

export const initialReviewState: PullRequestReviewState = {
  restored: false,
  drafts: noReviewDrafts,
  kept: noReviewDrafts,
  keepingRefused: false,
  setAsideAs: null,
  heldReplies: [],
  ledTo: null,
  tasks: [],
  verdict: null,
  dialog: null,
  threadFolds: {},
  reactionPicker: null,
  laterComments: {},
  threadReadings: {},
  reviewerSearch: idleReviewerSearch,
  handedOff: null,
}

/** What a review is decided on: the pull request as the panel shows it. */
export interface ReviewFacts {
  /** The commit the diff on screen was read at. */
  readonly headSha: string | null
  readonly verdicts: ReadonlyArray<ReviewVerdict>
  readonly diff: { readonly _tag: 'Reading' } | { readonly _tag: 'Unreadable' } | { readonly _tag: 'Read'; readonly files: ReadonlyArray<PullRequestFile> }
  /** `waiting`: commits newer than the diff on screen were pushed; `loading`: the person asked for them. */
  readonly newCommits: 'none' | 'waiting' | 'loading'
}

/** What the panel must do about a message, past holding the new state. */
export type ReviewAsk =
  | { readonly _tag: 'Write'; readonly write: PullRequestReviewWrite }
  | { readonly _tag: 'ReadThreadComments'; readonly threadId: string; readonly cursor: string }
  | { readonly _tag: 'FindReviewers'; readonly query: string }
  | { readonly _tag: 'FocusField'; readonly field: ReviewField }
  | { readonly _tag: 'ShowFile'; readonly path: string }
  | { readonly _tag: 'ReadAgain' }
  | { readonly _tag: 'LoadNewCommits' }
  | { readonly _tag: 'HandOffFinding'; readonly subjectId: string }

export interface ReviewStep {
  readonly review: PullRequestReviewState
  readonly asks: ReadonlyArray<ReviewAsk>
}

export const fieldTextOf = (review: PullRequestReviewState, field: ReviewField): string | null => {
  const key = reviewFieldKey(field)
  return review.drafts.texts.find(held => reviewFieldKey(held.field) === key)?.text ?? null
}

const withFieldText = (drafts: ReviewDrafts, field: ReviewField, text: string): ReviewDrafts => {
  const key = reviewFieldKey(field)
  const held = drafts.texts.some(entry => reviewFieldKey(entry.field) === key)
  return {
    ...drafts,
    texts: held ? drafts.texts.map(entry => (reviewFieldKey(entry.field) === key ? { field, text } : entry)) : [...drafts.texts, { field, text }],
  }
}

const withoutField = (drafts: ReviewDrafts, key: string): ReviewDrafts => ({
  ...drafts,
  texts: drafts.texts.filter(entry => reviewFieldKey(entry.field) !== key),
})

const isAt = (anchor: ReviewAnchor) => {
  const key = reviewAnchorKey(anchor)
  return (comment: { readonly anchor: ReviewAnchor }) => reviewAnchorKey(comment.anchor) === key
}

export const taskOf = (review: PullRequestReviewState, key: string): ReviewTask | null => review.tasks.find(task => task.key === key) ?? null

export const isTaskRunning = (task: ReviewTask | null): boolean => task !== null && task.failure === null

const withoutTask = (review: PullRequestReviewState, key: string) => review.tasks.filter(task => task.key !== key)

/** The verdict the review would carry: the one picked while the forge still offers it, else a plain comment, else the first offered. */
export const verdictInForce = (review: PullRequestReviewState, offered: ReadonlyArray<ReviewVerdict>): ReviewVerdict | null => {
  if (review.verdict !== null && offered.includes(review.verdict)) {
    return review.verdict
  }
  return offered.includes('comment') ? 'comment' : (offered[0] ?? null)
}

/** The kept comments with a change the person has not taken in yet: sending the older text would surprise them. */
export const unsavedEditsOf = (review: PullRequestReviewState): ReadonlyArray<ReviewAnchor> =>
  review.drafts.comments.flatMap(({ anchor, body }) => {
    const text = fieldTextOf(review, { _tag: 'Line', anchor, quote: '' })
    return text === null || text === body ? [] : [anchor]
  })

/** What was sent under `taskKey` and never answered, once nothing is on its way any more. */
export const unansweredWriteOf = (review: PullRequestReviewState, taskKey: string): PullRequestReviewWrite | null =>
  isTaskRunning(taskOf(review, taskKey)) ? null : (review.drafts.unanswered.find(write => writeTaskKey(write) === taskKey) ?? null)

/** What keeps the review from being sent. */
export type SubmissionBlock =
  | { readonly _tag: 'NoVerdict' }
  | { readonly _tag: 'DiffReading' }
  | { readonly _tag: 'DiffUnreadable' }
  | { readonly _tag: 'CommitUnknown' }
  | { readonly _tag: 'MaybeSent' }
  | { readonly _tag: 'UnsavedEdit'; readonly anchor: ReviewAnchor }
  | { readonly _tag: 'LinesMissing' }
  | { readonly _tag: 'SummaryTooLong' }
  | { readonly _tag: 'SummaryMissing'; readonly verdict: ReviewVerdict }

export type SubmissionStanding =
  | { readonly _tag: 'Ready'; readonly submission: ReviewSubmission }
  | { readonly _tag: 'Blocked'; readonly block: SubmissionBlock }

const blocked = (block: SubmissionBlock): SubmissionStanding => ({ _tag: 'Blocked', block })

/** The review as it would be sent now, or the first thing that keeps it from being sent. */
export const submissionStandingOf = (review: PullRequestReviewState, facts: ReviewFacts): SubmissionStanding => {
  const verdict = verdictInForce(review, facts.verdicts)
  const { diff, headSha } = facts
  const { comments } = review.drafts
  const body = fieldTextOf(review, { _tag: 'Summary' }) ?? ''
  const [unsaved] = unsavedEditsOf(review)
  if (verdict === null) {
    return blocked({ _tag: 'NoVerdict' })
  }
  if (diff._tag !== 'Read') {
    return blocked({ _tag: diff._tag === 'Reading' ? 'DiffReading' : 'DiffUnreadable' })
  }
  if (headSha === null || headSha === '') {
    return blocked({ _tag: 'CommitUnknown' })
  }
  if (unansweredWriteOf(review, reviewFieldKey({ _tag: 'Summary' })) !== null) {
    return blocked({ _tag: 'MaybeSent' })
  }
  if (unsaved !== undefined) {
    return blocked({ _tag: 'UnsavedEdit', anchor: unsaved })
  }
  if (comments.some(comment => draftStandingIn(diff.files, comment) === 'missing')) {
    return blocked({ _tag: 'LinesMissing' })
  }
  if (body.trim() !== '' && !isCommentBody(body)) {
    return blocked({ _tag: 'SummaryTooLong' })
  }
  if (!isReviewWorthSending({ verdict, body, comments })) {
    return blocked({ _tag: 'SummaryMissing', verdict })
  }
  return {
    _tag: 'Ready',
    submission: {
      _tag: 'SubmitReview',
      verdict,
      body,
      comments: comments.map(({ anchor, body: said }) => ({ anchor, body: said })),
      expectedHeadSha: headSha,
    },
  }
}

/** A thread's comments read so far, and what asks for the rest. */
export const threadCommentsOf = (thread: ReviewThread, review: PullRequestReviewState): ReviewThreadCommentsPage => {
  const later = review.laterComments[thread.id]
  if (later === undefined) {
    return { comments: thread.comments, nextCommentsCursor: thread.nextCommentsCursor }
  }
  const first = new Set(thread.comments.map((comment: PullRequestComment) => comment.id))
  return { comments: [...thread.comments, ...later.comments.filter(comment => !first.has(comment.id))], nextCommentsCursor: later.nextCommentsCursor }
}

const step = (review: PullRequestReviewState, ...asks: ReadonlyArray<ReviewAsk>): ReviewStep => ({ review, asks })

const startedTask = (review: PullRequestReviewState, key: string): PullRequestReviewState => ({
  ...review,
  tasks: [...withoutTask(review, key), { key, failure: null }],
})

const failedTask = (review: PullRequestReviewState, key: string, failure: PullRequestWriteFailure): PullRequestReviewState => ({
  ...review,
  tasks: [...withoutTask(review, key), { key, failure }],
})

const without = <A>(record: Readonly<Record<string, A>>, key: string): Readonly<Record<string, A>> => {
  const { [key]: _gone, ...rest } = record
  return rest
}

/** Reads a thread's later pages again from the cursor `activity` gives, or lets them go with a thread that is gone or is now whole. */
const threadReadAgain = (review: PullRequestReviewState, threadId: string, activity: PullRequestActivity): ReviewStep => {
  const cursor = activity.threads.find(({ id }) => id === threadId)?.nextCommentsCursor ?? null
  const key = threadCommentsTaskKey(threadId)
  if (cursor === null) {
    return step({
      ...review,
      tasks: withoutTask(review, key),
      laterComments: without(review.laterComments, threadId),
      threadReadings: without(review.threadReadings, threadId),
    })
  }
  const reading = review.threadReadings[threadId]
  const shown = review.laterComments[threadId]?.comments.length ?? 0
  const atLeast = reading === undefined ? shown : Math.max(reading.atLeast, shown + 1)
  return step(
    { ...startedTask(review, key), threadReadings: { ...review.threadReadings, [threadId]: { cursor, comments: [], atLeast } } },
    { _tag: 'ReadThreadComments', threadId, cursor },
  )
}

/**
 * The later pages of a long thread continue one answer, so a newer one has them read again from its own cursor. What
 * was unfolded stays on screen until as much of it is read again.
 */
export const afterActivityRead = (review: PullRequestReviewState, activity: PullRequestActivity): ReviewStep => {
  let next = review
  const asks: Array<ReviewAsk> = []
  for (const threadId of new Set([...Object.keys(review.laterComments), ...Object.keys(review.threadReadings)])) {
    const reread = threadReadAgain(next, threadId, activity)
    next = reread.review
    asks.push(...reread.asks)
  }
  return step(next, ...asks)
}

const threadCommentsRead = (review: PullRequestReviewState, threadId: string, cursor: string, output: ReviewThreadCommentsOutput): ReviewStep => {
  const reading = review.threadReadings[threadId]
  if (reading === undefined || reading.cursor !== cursor) {
    return step(review)
  }
  const key = threadCommentsTaskKey(threadId)
  const threadReadings = without(review.threadReadings, threadId)
  if (output._tag !== 'Found') {
    return step(failedTask({ ...review, threadReadings }, key, { _tag: 'Failed', message: readFailureMessage(output) }))
  }
  const held = new Set(reading.comments.map(({ id }) => id))
  const comments = [...reading.comments, ...output.page.comments.filter(({ id }) => !held.has(id))]
  const { nextCommentsCursor } = output.page
  return nextCommentsCursor !== null && comments.length < reading.atLeast
    ? step(
        { ...review, threadReadings: { ...threadReadings, [threadId]: { ...reading, cursor: nextCommentsCursor, comments } } },
        { _tag: 'ReadThreadComments', threadId, cursor: nextCommentsCursor },
      )
    : step({
        ...review,
        threadReadings,
        tasks: withoutTask(review, key),
        laterComments: { ...review.laterComments, [threadId]: { comments, nextCommentsCursor } },
      })
}

/** Sending one of these twice would show twice on the forge. */
const showsTwiceWhenRepeated = (write: PullRequestReviewWrite): boolean => write._tag === 'Comment' || write._tag === 'Reply' || write._tag === 'SubmitReview'

const withoutUnanswered = (drafts: ReviewDrafts, taskKey: string): ReviewDrafts => ({
  ...drafts,
  unanswered: drafts.unanswered.filter(write => writeTaskKey(write) !== taskKey),
})

/** The drafts with what was not taken: its field may have been put away while the answer was awaited. */
const withTextBack = (review: PullRequestReviewState, write: PullRequestReviewWrite): ReviewDrafts => {
  const drafts = withoutUnanswered(review.drafts, writeTaskKey(write))
  if (write._tag !== 'Comment' && write._tag !== 'Reply') {
    return drafts
  }
  const field: ReviewField = write._tag === 'Reply' ? { _tag: 'Reply', threadId: write.threadId } : { _tag: 'Comment' }
  return fieldTextOf(review, field) === null ? withFieldText(drafts, field, write.body) : drafts
}

const sent = (review: PullRequestReviewState, write: PullRequestReviewWrite): ReviewStep => {
  const key = writeTaskKey(write)
  if (isTaskRunning(taskOf(review, key)) || unansweredWriteOf(review, key) !== null) {
    return step(review)
  }
  // Marked before it leaves: closing the panel or the page throws the answer away.
  const drafts = showsTwiceWhenRepeated(write) ? { ...review.drafts, unanswered: [...withoutUnanswered(review.drafts, key).unanswered, write] } : review.drafts
  return step(startedTask({ ...review, drafts, handedOff: null }, key), { _tag: 'Write', write })
}

const writeOfField = (field: Extract<ReviewField, { readonly _tag: 'Comment' | 'Reply' | 'Edit' }>, body: string): PullRequestReviewWrite => {
  switch (field._tag) {
    case 'Comment':
      return { _tag: 'Comment', body }
    case 'Reply':
      return { _tag: 'Reply', threadId: field.threadId, body }
    case 'Edit':
      return { _tag: 'EditComment', commentId: field.commentId, place: field.place, body }
  }
}

const submittedField = (review: PullRequestReviewState, field: ReviewField, facts: ReviewFacts): ReviewStep => {
  if (field._tag === 'Summary') {
    const standing = submissionStandingOf(review, facts)
    return standing._tag === 'Ready' ? sent(review, standing.submission) : step(review)
  }
  const text = fieldTextOf(review, field) ?? ''
  if (!isCommentBody(text)) {
    return step(review)
  }
  if (field._tag !== 'Line') {
    return sent(review, writeOfField(field, text))
  }
  const comment: KeptComment = { anchor: field.anchor, quote: field.quote, body: text }
  const { comments, ...others } = withoutField(review.drafts, reviewFieldKey(field))
  const held = comments.some(isAt(field.anchor))
  return step({
    ...review,
    drafts: { ...others, comments: held ? comments.map(kept => (isAt(field.anchor)(kept) ? comment : kept)) : [...comments, comment] },
  })
}

const openedField = (review: PullRequestReviewState, field: ReviewField, text: string): ReviewStep => {
  const kept = field._tag === 'Line' ? review.drafts.comments.find(isAt(field.anchor)) : undefined
  const started = fieldTextOf(review, field) ?? kept?.body ?? text
  return step({ ...review, drafts: withFieldText(review.drafts, field, started) }, { _tag: 'FocusField', field })
}

const stretchedLines = (review: PullRequestReviewState, from: ReviewAnchor, to: ReviewAnchor, quote: QuotedLines): ReviewStep => {
  const field: ReviewField = { _tag: 'Line', anchor: to, quote }
  const text = fieldTextOf(review, { _tag: 'Line', anchor: from, quote: '' })
  const taken = review.drafts.comments.some(isAt(to)) || fieldTextOf(review, field) !== null
  if (text === null || taken) {
    return step(review)
  }
  const left = withoutField(review.drafts, reviewFieldKey({ _tag: 'Line', anchor: from, quote: '' }))
  return step({ ...review, drafts: withFieldText(left, field, text) }, { _tag: 'FocusField', field })
}

/** The drafts once `write` was taken: what the person typed or changed since it was sent stays. */
const draftsAfter = (drafts: ReviewDrafts, write: PullRequestReviewWrite): ReviewDrafts => {
  if (!('body' in write)) {
    return drafts
  }
  const key = writeTaskKey(write)
  const gone = write._tag === 'SubmitReview' ? write.comments : []
  const wasSent = (anchor: ReviewAnchor, text: string) => gone.some(comment => isAt(anchor)(comment) && comment.body === text)
  return {
    ...withoutUnanswered(drafts, key),
    texts: drafts.texts.filter(({ field, text }) =>
      field._tag === 'Line' ? !wasSent(field.anchor, text) : reviewFieldKey(field) !== key || text !== write.body,
    ),
    comments: drafts.comments.filter(({ anchor, body }) => !wasSent(anchor, body)),
  }
}

const writeTaken = (review: PullRequestReviewState, write: PullRequestReviewWrite): ReviewStep => {
  const taken = { ...review, tasks: withoutTask(review, writeTaskKey(write)), drafts: draftsAfter(review.drafts, write) }
  switch (write._tag) {
    case 'SubmitReview':
      return step({ ...taken, verdict: null, dialog: review.dialog === 'submit' ? null : review.dialog }, { _tag: 'ReadAgain' })
    case 'SetReviewerRequested':
      return review.dialog === 'reviewers'
        ? step(taken, { _tag: 'ReadAgain' }, { _tag: 'FindReviewers', query: review.reviewerSearch.query })
        : step(taken, { _tag: 'ReadAgain' })
    case 'SetThreadResolved': {
      const { [write.threadId]: _fold, ...threadFolds } = review.threadFolds
      return step({ ...taken, threadFolds }, { _tag: 'ReadAgain' })
    }
    case 'Reply':
      return step({ ...taken, heldReplies: review.heldReplies.filter(threadId => threadId !== write.threadId) }, { _tag: 'ReadAgain' })
    case 'Comment':
    case 'EditComment':
    case 'SetReaction':
      return step(taken, { _tag: 'ReadAgain' })
  }
}

const writeAnswered = (review: PullRequestReviewState, write: PullRequestReviewWrite, output: PullRequestReviewOutput): ReviewStep => {
  const key = writeTaskKey(write)
  switch (output._tag) {
    case 'Done':
      return writeTaken(review, write)
    case 'HeldInPendingReview': {
      const taken = writeTaken(review, write)
      return write._tag === 'Reply' ? { ...taken, review: { ...taken.review, heldReplies: [...taken.review.heldReplies, write.threadId] } } : taken
    }
    case 'Unconfirmed':
      return step(failedTask(review, key, { _tag: 'Failed', message: output.message }))
    default:
      return step(failedTask({ ...review, drafts: withTextBack(review, write) }, key, writeFailureOf(output)))
  }
}

const toldWhetherSent = (review: PullRequestReviewState, taskKey: string, arrived: boolean): ReviewStep => {
  const write = unansweredWriteOf(review, taskKey)
  if (write === null) {
    return step(review)
  }
  return arrived ? writeTaken(review, write) : step({ ...review, drafts: withTextBack(review, write), tasks: withoutTask(review, taskKey) })
}

/** What was typed before the kept drafts were read stands; everything else comes back. */
const restoredDrafts = (review: PullRequestReviewState, kept: ReviewDrafts): ReviewDrafts => ({
  comments: [...kept.comments.filter(comment => !review.drafts.comments.some(isAt(comment.anchor))), ...review.drafts.comments],
  texts: [...kept.texts.filter(entry => fieldTextOf(review, entry.field) === null), ...review.drafts.texts],
  unanswered: [
    ...kept.unanswered.filter(write => !review.drafts.unanswered.some(own => writeTaskKey(own) === writeTaskKey(write))),
    ...review.drafts.unanswered,
  ],
})

const searchedReviewers = (review: PullRequestReviewState, query: string): ReviewStep =>
  step({ ...review, reviewerSearch: { ...review.reviewerSearch, query, searching: true, problem: null } }, { _tag: 'FindReviewers', query })

export const reviewAfter = (review: PullRequestReviewState, message: ReviewMessage, facts: ReviewFacts): ReviewStep => {
  switch (message._tag) {
    case 'TypedText':
      return step({ ...review, drafts: withFieldText(review.drafts, message.field, message.text) })
    case 'OpenedField':
      return openedField(review, message.field, message.text)
    case 'ClosedField': {
      const key = reviewFieldKey(message.field)
      const drafts = withoutField(review.drafts, key)
      // What is on its way still needs its answer.
      return isTaskRunning(taskOf(review, key))
        ? step({ ...review, drafts })
        : step({ ...review, drafts: withoutUnanswered(drafts, key), tasks: withoutTask(review, key) })
    }
    case 'SubmittedField':
      return submittedField(review, message.field, facts)
    case 'StretchedLines':
      return stretchedLines(review, message.from, message.to, message.quote)
    case 'RemovedKeptComment': {
      const stays = review.drafts.comments.filter(comment => !isAt(message.anchor)(comment))
      return step({ ...review, drafts: { ...review.drafts, comments: stays } })
    }
    case 'ToggledThread':
      return step({ ...review, threadFolds: { ...review.threadFolds, [message.threadId]: message.open } })
    case 'ToggledReactionPicker':
      return step({ ...review, reactionPicker: message.open ? reactionTaskKey(message.subjectId) : null })
    case 'PickedReaction': {
      const { subjectId, content, reacted } = message
      return sent({ ...review, reactionPicker: null }, { _tag: 'SetReaction', subjectId, content, reacted })
    }
    case 'ClickedSetThreadResolved':
      return sent(review, { _tag: 'SetThreadResolved', threadId: message.threadId, resolved: message.resolved })
    case 'ClickedMoreThreadComments': {
      const { threadId, cursor } = message
      const key = threadCommentsTaskKey(threadId)
      const reading = { cursor, comments: review.laterComments[threadId]?.comments ?? [], atLeast: 0 }
      return isTaskRunning(taskOf(review, key))
        ? step(review)
        : step(
            { ...startedTask(review, key), threadReadings: { ...review.threadReadings, [threadId]: reading } },
            { _tag: 'ReadThreadComments', threadId, cursor },
          )
    }
    case 'OpenedDialog':
      return message.dialog === 'reviewers'
        ? searchedReviewers({ ...review, dialog: 'reviewers', reviewerSearch: idleReviewerSearch }, '')
        : step({ ...review, dialog: message.dialog })
    case 'ClosedDialog':
      return step({ ...review, dialog: null })
    case 'PickedVerdict':
      return step({ ...review, verdict: message.verdict })
    case 'TypedReviewerSearch':
      return searchedReviewers(review, message.query)
    case 'ClickedSetReviewerRequested':
      return sent(review, { _tag: 'SetReviewerRequested', reviewer: message.reviewer, requested: message.requested })
    case 'ClickedLoadNewCommits':
      return step({ ...review, tasks: review.tasks.filter(task => task.failure?._tag !== 'HeadMoved') }, { _tag: 'LoadNewCommits' })
    case 'ClickedGoToComment': {
      const { anchor } = message
      return step(
        { ...review, dialog: null, ledTo: reviewFieldKey({ _tag: 'Line', anchor, quote: '' }) },
        { _tag: 'ShowFile', path: anchor.path },
        { _tag: 'FocusField', field: { _tag: 'Line', anchor, quote: '' } },
      )
    }
    case 'ToldWhetherSent':
      return toldWhetherSent(review, message.taskKey, message.sent)
    case 'ClickedFixFinding':
      return step(review, { _tag: 'HandOffFinding', subjectId: message.subjectId })
    case 'RestoredDrafts':
      return step({ ...review, restored: true, drafts: restoredDrafts(review, message.drafts), kept: message.drafts, setAsideAs: message.setAsideAs })
    case 'SucceededKeepDrafts':
      return step({
        ...review,
        kept: storedDraftsAfter(review.kept, message.change),
        keepingRefused: false,
        setAsideAs: message.setAsideAs ?? review.setAsideAs,
      })
    case 'FailedKeepDrafts':
      return step({ ...review, keepingRefused: true })
    case 'ChangedKeptDrafts': {
      const { change } = message
      return step({ ...review, kept: storedDraftsAfter(review.kept, change), drafts: shownDraftsAfter(review.drafts, change) })
    }
    case 'SucceededWriteReview':
      return writeAnswered(review, message.write, message.output)
    case 'FailedWriteReview':
      return step(failedTask(review, writeTaskKey(message.write), { _tag: 'Failed', message: message.message }))
    case 'SucceededReadThreadComments':
      return threadCommentsRead(review, message.threadId, message.cursor, message.output)
    case 'FailedReadThreadComments': {
      const { threadId } = message
      return review.threadReadings[threadId]?.cursor === message.cursor
        ? step(
            failedTask({ ...review, threadReadings: without(review.threadReadings, threadId) }, threadCommentsTaskKey(threadId), {
              _tag: 'Failed',
              message: message.message,
            }),
          )
        : step(review)
    }
    case 'SucceededFindReviewers': {
      const { output } = message
      const { reviewerSearch } = review
      return step({
        ...review,
        reviewerSearch:
          output._tag === 'Found'
            ? { ...reviewerSearch, searching: false, found: output.reviewers, problem: null }
            : { ...reviewerSearch, searching: false, problem: readFailureMessage(output) },
      })
    }
    case 'FailedFindReviewers':
      return step({ ...review, reviewerSearch: { ...review.reviewerSearch, searching: false, problem: message.message } })
    case 'CompletedFocusField':
      return step(review)
  }
}
