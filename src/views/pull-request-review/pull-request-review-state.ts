import { Schema } from 'effect'
import { ReviewThreadCommentsPage, ReviewVerdict } from '../../domain/pull-request-activity.ts'
import type { PullRequestComment, ReviewThread } from '../../domain/pull-request-activity.ts'
import { draftStandingIn } from '../../domain/diff-placement.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { isCommentBody, isReviewWorthSending, reviewAnchorKey, ReviewerCandidates } from '../../domain/pull-request-review.ts'
import type { PullRequestReviewWrite, ReviewAnchor, ReviewSubmission } from '../../domain/pull-request-review.ts'
import { PullRequestWriteFailure, writeFailureOf } from '../pull-request-actions/pull-request-action-state.ts'
import { readFailureMessage } from '../queries/read-failure-message.ts'
import { ReviewDialog, ReviewDrafts, reviewFieldKey } from './pull-request-review-message.ts'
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

export const PullRequestReviewState = Schema.Struct({
  /** The drafts kept in this browser were read; until then, writing them back would lose them. */
  restored: Schema.Boolean,
  drafts: ReviewDrafts,
  tasks: Schema.Array(ReviewTask),
  verdict: Schema.NullOr(ReviewVerdict),
  dialog: Schema.NullOr(ReviewDialog),
  /** What the person opened (`true`) or folded (`false`); every other thread shows until it is resolved. */
  threadFolds: Schema.Record(Schema.String, Schema.Boolean),
  /** The task key of the reactions whose picker is open. */
  reactionPicker: Schema.NullOr(Schema.String),
  /** What was read of long threads past the comments their first answer holds, by thread. */
  laterComments: Schema.Record(Schema.String, ReviewThreadCommentsPage),
  reviewerSearch: ReviewerSearch,
  handedOff: Schema.NullOr(Schema.Struct({ subjectId: Schema.String, threadTitle: Schema.NullOr(Schema.String) })),
})
export type PullRequestReviewState = typeof PullRequestReviewState.Type

const idleReviewerSearch: ReviewerSearch = { query: '', searching: false, found: null, problem: null }

export const initialReviewState: PullRequestReviewState = {
  restored: false,
  drafts: { comments: [], texts: [] },
  tasks: [],
  verdict: null,
  dialog: null,
  threadFolds: {},
  reactionPicker: null,
  laterComments: {},
  reviewerSearch: idleReviewerSearch,
  handedOff: null,
}

/** What a review is decided on: the pull request as the panel shows it. */
export interface ReviewFacts {
  readonly headSha: string | null
  readonly verdicts: ReadonlyArray<ReviewVerdict>
  /** `null` until the diff was read. */
  readonly files: ReadonlyArray<PullRequestFile> | null
}

/** What the panel must do about a message, past holding the new state. */
export type ReviewAsk =
  | { readonly _tag: 'Write'; readonly write: PullRequestReviewWrite }
  | { readonly _tag: 'ReadThreadComments'; readonly threadId: string; readonly cursor: string }
  | { readonly _tag: 'FindReviewers'; readonly query: string }
  | { readonly _tag: 'FocusField'; readonly field: ReviewField }
  | { readonly _tag: 'ReadAgain' }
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

export const resolveTaskKey = (threadId: string) => `resolve:${threadId}`
export const reactionTaskKey = (subjectId: string | null) => `reaction:${subjectId ?? 'description'}`
export const reviewerTaskKey = (reviewer: { readonly kind: string; readonly login: string }) => `reviewer:${reviewer.kind}:${reviewer.login}`
const threadCommentsTaskPrefix = 'comments:'
export const threadCommentsTaskKey = (threadId: string) => `${threadCommentsTaskPrefix}${threadId}`

/** One task runs per key: a field's own key for what is written in it. */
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

/** The review as it would be sent now, or `null` while it says nothing or holds a comment on lines the diff no longer shows. */
export const submissionOf = (review: PullRequestReviewState, facts: ReviewFacts): ReviewSubmission | null => {
  const verdict = verdictInForce(review, facts.verdicts)
  const { files } = facts
  const { comments } = review.drafts
  const body = fieldTextOf(review, { _tag: 'Summary' }) ?? ''
  if (verdict === null || facts.headSha === null || facts.headSha === '' || files === null || !isReviewWorthSending({ verdict, body, comments })) {
    return null
  }
  return comments.some(comment => draftStandingIn(files, comment) === 'missing') || (body.trim() !== '' && !isCommentBody(body))
    ? null
    : {
        _tag: 'SubmitReview',
        verdict,
        body,
        comments: comments.map(({ anchor, body: said }) => ({ anchor, body: said })),
        expectedHeadSha: facts.headSha,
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

/** The pages read of long threads continue one answer: a newer one starts them again, and a page still on its way is dropped. */
export const afterActivityRead = (review: PullRequestReviewState): PullRequestReviewState => ({
  ...review,
  laterComments: {},
  tasks: review.tasks.filter(task => !task.key.startsWith(threadCommentsTaskPrefix)),
})

const step = (review: PullRequestReviewState, ...asks: ReadonlyArray<ReviewAsk>): ReviewStep => ({ review, asks })

const startedTask = (review: PullRequestReviewState, key: string): PullRequestReviewState => ({
  ...review,
  tasks: [...withoutTask(review, key), { key, failure: null }],
})

const failedTask = (review: PullRequestReviewState, key: string, failure: PullRequestWriteFailure): PullRequestReviewState => ({
  ...review,
  tasks: [...withoutTask(review, key), { key, failure }],
})

const sent = (review: PullRequestReviewState, write: PullRequestReviewWrite): ReviewStep => {
  const key = writeTaskKey(write)
  return isTaskRunning(taskOf(review, key)) ? step(review) : step(startedTask({ ...review, handedOff: null }, key), { _tag: 'Write', write })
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
    const submission = submissionOf(review, facts)
    return submission === null ? step(review) : sent(review, submission)
  }
  const text = fieldTextOf(review, field) ?? ''
  if (!isCommentBody(text)) {
    return step(review)
  }
  if (field._tag !== 'Line') {
    return sent(review, writeOfField(field, text))
  }
  const comment: KeptComment = { anchor: field.anchor, quote: field.quote, body: text }
  const { comments, texts } = withoutField(review.drafts, reviewFieldKey(field))
  const held = comments.some(isAt(field.anchor))
  return step({
    ...review,
    drafts: { texts, comments: held ? comments.map(kept => (isAt(field.anchor)(kept) ? comment : kept)) : [...comments, comment] },
  })
}

const openedField = (review: PullRequestReviewState, field: ReviewField, text: string): ReviewStep => {
  const kept = field._tag === 'Line' ? review.drafts.comments.find(isAt(field.anchor)) : undefined
  const started = fieldTextOf(review, field) ?? kept?.body ?? text
  return step({ ...review, drafts: withFieldText(review.drafts, field, started) }, { _tag: 'FocusField', field })
}

const stretchedLines = (review: PullRequestReviewState, from: ReviewAnchor, to: ReviewAnchor, quote: string): ReviewStep => {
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
  const texts = drafts.texts.filter(entry => reviewFieldKey(entry.field) !== key || entry.text !== write.body)
  const comments =
    write._tag === 'SubmitReview'
      ? drafts.comments.filter(kept => !write.comments.some(gone => isAt(gone.anchor)(kept) && gone.body === kept.body))
      : drafts.comments
  return { texts, comments }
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
    case 'Comment':
    case 'Reply':
    case 'EditComment':
    case 'SetReaction':
      return step(taken, { _tag: 'ReadAgain' })
  }
}

/** What was typed before the kept drafts were read stands; everything else comes back. */
const restoredDrafts = (review: PullRequestReviewState, kept: ReviewDrafts): ReviewDrafts => ({
  comments: [...kept.comments.filter(comment => !review.drafts.comments.some(isAt(comment.anchor))), ...review.drafts.comments],
  texts: [...kept.texts.filter(entry => fieldTextOf(review, entry.field) === null), ...review.drafts.texts],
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
      return step({ ...review, drafts: withoutField(review.drafts, key), tasks: withoutTask(review, key) })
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
      return isTaskRunning(taskOf(review, key)) ? step(review) : step(startedTask(review, key), { _tag: 'ReadThreadComments', threadId, cursor })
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
      return step({ ...review, tasks: withoutTask(review, reviewFieldKey({ _tag: 'Summary' })) }, { _tag: 'ReadAgain' })
    case 'ClickedFixFinding':
      return step(review, { _tag: 'HandOffFinding', subjectId: message.subjectId })
    case 'RestoredDrafts':
      return step({ ...review, restored: true, drafts: restoredDrafts(review, message.drafts) })
    case 'SucceededWriteReview':
      return message.output._tag === 'Done'
        ? writeTaken(review, message.write)
        : step(failedTask(review, writeTaskKey(message.write), writeFailureOf(message.output)))
    case 'FailedWriteReview':
      return step(failedTask(review, writeTaskKey(message.write), { _tag: 'Failed', message: message.message }))
    case 'SucceededReadThreadComments': {
      const { threadId, output } = message
      const key = threadCommentsTaskKey(threadId)
      if (!isTaskRunning(taskOf(review, key))) {
        return step(review)
      }
      if (output._tag !== 'Found') {
        return step(failedTask(review, key, { _tag: 'Failed', message: readFailureMessage(output) }))
      }
      const comments = [...(review.laterComments[threadId]?.comments ?? []), ...output.page.comments]
      return step({
        ...review,
        tasks: withoutTask(review, key),
        laterComments: { ...review.laterComments, [threadId]: { comments, nextCommentsCursor: output.page.nextCommentsCursor } },
      })
    }
    case 'FailedReadThreadComments': {
      const key = threadCommentsTaskKey(message.threadId)
      return step(isTaskRunning(taskOf(review, key)) ? failedTask(review, key, { _tag: 'Failed', message: message.message }) : review)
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
