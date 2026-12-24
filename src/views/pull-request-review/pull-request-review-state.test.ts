import { describe, expect, it } from '@effect/vitest'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import { makePullRequestComment, makePullRequestFile, makeReviewThread } from '../../testing/pull-request-fixtures.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { KeptComment, ReviewField } from './pull-request-review-message.ts'
import {
  afterActivityRead,
  fieldTextOf,
  initialReviewState,
  reviewAfter,
  submissionOf,
  taskOf,
  threadCommentsOf,
  verdictInForce,
} from './pull-request-review-state.ts'
import type { PullRequestReviewState, ReviewAsk, ReviewFacts } from './pull-request-review-state.ts'

const facts: ReviewFacts = { headSha: 'aaaa', verdicts: ['comment', 'approve', 'request-changes'], files: [makePullRequestFile()] }

const anchor: ReviewAnchor = { path: 'src/queue.ts', start: null, end: { side: 'new', line: 2 } }
const kept: KeptComment = { anchor, quote: 'const open = true', body: 'Why open?' }
const line: ReviewField = { _tag: 'Line', anchor, quote: kept.quote }
const summary: ReviewField = { _tag: 'Summary' }
const comment: ReviewField = { _tag: 'Comment' }

const withDrafts = (drafts: Partial<PullRequestReviewState['drafts']>): PullRequestReviewState => ({
  ...initialReviewState,
  drafts: { ...initialReviewState.drafts, ...drafts },
})

/** The state after every message, with what the last one asked for. */
const after = (review: PullRequestReviewState, ...messages: ReadonlyArray<ReviewMessage>) => {
  let step: { readonly review: PullRequestReviewState; readonly asks: ReadonlyArray<ReviewAsk> } = { review, asks: [] }
  for (const message of messages) {
    step = reviewAfter(step.review, message, facts)
  }
  return step
}

describe('reviewAfter: comments on lines', () => {
  it('keeps a comment for the review instead of sending it, and edits it in place', () => {
    const added = after(
      initialReviewState,
      ReviewMessage.OpenedField({ field: line, text: '' }),
      ReviewMessage.TypedText({ field: line, text: 'Why open?' }),
      ReviewMessage.SubmittedField({ field: line }),
    )
    expect(added).toEqual({ review: withDrafts({ comments: [kept] }), asks: [] })

    const edited = after(added.review, ReviewMessage.OpenedField({ field: line, text: kept.body }))
    expect(fieldTextOf(edited.review, line)).toBe('Why open?')
    expect(after(edited.review, ReviewMessage.TypedText({ field: line, text: 'Why?' }), ReviewMessage.SubmittedField({ field: line })).review.drafts).toEqual({
      comments: [{ ...kept, body: 'Why?' }],
      texts: [],
    })
  })

  it('keeps no blank comment', () => {
    const blank = withDrafts({ texts: [{ field: line, text: '  ' }] })
    expect(after(blank, ReviewMessage.SubmittedField({ field: line }))).toEqual({ review: blank, asks: [] })
  })

  it('moves what is being written to the lines it now covers, unless a comment is there already', () => {
    const to: ReviewAnchor = { ...anchor, start: { side: 'new', line: 1 } }
    const writing = withDrafts({ texts: [{ field: line, text: 'Both' }] })
    const stretched = ReviewMessage.StretchedLines({ from: anchor, to, quote: kept.quote })

    expect(after(writing, stretched).review.drafts.texts).toEqual([{ field: { ...line, anchor: to }, text: 'Both' }])
    const taken = { ...writing, drafts: { ...writing.drafts, comments: [{ ...kept, anchor: to }] } }
    expect(after(taken, stretched).review).toBe(taken)
  })
})

describe('reviewAfter: what is sent', () => {
  it('sends a comment once however often it is submitted, and keeps what was typed since', () => {
    const write = { _tag: 'Comment', body: 'Hello' } as const
    const sent = after(initialReviewState, ReviewMessage.TypedText({ field: comment, text: 'Hello' }), ReviewMessage.SubmittedField({ field: comment }))
    expect(sent.asks).toEqual([{ _tag: 'Write', write }])
    expect(after(sent.review, ReviewMessage.SubmittedField({ field: comment })).asks).toEqual([])

    const done = ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Done' } })
    expect(after(sent.review, done)).toEqual({ review: initialReviewState, asks: [{ _tag: 'ReadAgain' }] })
    expect(fieldTextOf(after(sent.review, ReviewMessage.TypedText({ field: comment, text: 'Hello, and' }), done).review, comment)).toBe('Hello, and')
  })

  it('keeps every draft when the review is refused, and says why', () => {
    const review = withDrafts({ comments: [kept], texts: [{ field: summary, text: 'Nearly' }] })
    const sent = after(review, ReviewMessage.SubmittedField({ field: summary }))
    const write = sent.asks[0]?._tag === 'Write' ? sent.asks[0].write : null
    if (write === null) {
      throw new Error('the review was not sent')
    }

    const refused = after(sent.review, ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'HeadMoved', headSha: 'bbbb' } }))
    expect(refused.review.drafts).toEqual(review.drafts)
    expect(refused.asks).toEqual([])
    expect(taskOf(refused.review, 'summary')?.failure).toEqual({ _tag: 'HeadMoved', headSha: 'bbbb' })

    const loaded = after(refused.review, ReviewMessage.ClickedLoadNewCommits())
    expect(loaded.asks).toEqual([{ _tag: 'ReadAgain' }])
    expect(taskOf(loaded.review, 'summary')).toBeNull()
  })

  it('clears only what the submitted review held', () => {
    const later: KeptComment = { ...kept, anchor: { ...anchor, end: { side: 'old', line: 2 } }, quote: 'const open = false' }
    const review = withDrafts({ comments: [kept], texts: [{ field: summary, text: 'Nearly' }] })
    const sent = after({ ...review, dialog: 'submit', verdict: 'approve' }, ReviewMessage.SubmittedField({ field: summary }))
    const write = {
      _tag: 'SubmitReview',
      verdict: 'approve',
      body: 'Nearly',
      comments: [{ anchor, body: kept.body }],
      expectedHeadSha: 'aaaa',
    } as const
    expect(sent.asks).toEqual([{ _tag: 'Write', write }])

    const grown = { ...sent.review, drafts: { ...sent.review.drafts, comments: [kept, later] } }
    const done = after(grown, ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Done' } })).review
    expect(done).toMatchObject({ dialog: null, verdict: null, tasks: [], drafts: { comments: [later], texts: [] } })
  })
})

describe('submissionOf', () => {
  const review = withDrafts({ comments: [kept] })

  it('sends a review with comments alone, but changes are requested in words', () => {
    expect(submissionOf(review, facts)).toMatchObject({ verdict: 'comment', body: '', expectedHeadSha: 'aaaa' })
    expect(submissionOf({ ...review, verdict: 'request-changes' }, facts)).toBeNull()
    expect(submissionOf(initialReviewState, facts)).toBeNull()
    expect(submissionOf({ ...initialReviewState, verdict: 'approve' }, facts)).toMatchObject({ verdict: 'approve', comments: [] })
  })

  it('sends nothing on a diff that is not read, or that no longer shows a commented line', () => {
    expect(submissionOf(review, { ...facts, files: null })).toBeNull()
    expect(submissionOf(review, { ...facts, headSha: null })).toBeNull()
    expect(submissionOf(review, { ...facts, files: [] })).toBeNull()
  })

  it('falls back to a plain comment when the picked verdict is no longer offered', () => {
    expect(verdictInForce({ ...review, verdict: 'approve' }, ['comment'])).toBe('comment')
    expect(verdictInForce(review, [])).toBeNull()
  })
})

describe('restored drafts', () => {
  it('brings back what was kept without replacing what was typed meanwhile', () => {
    const typed = withDrafts({ texts: [{ field: comment, text: 'new' }] })
    const drafts = {
      comments: [kept],
      texts: [
        { field: comment, text: 'old' },
        { field: summary, text: 'Nearly' },
      ],
    }
    expect(after(typed, ReviewMessage.RestoredDrafts({ drafts })).review).toEqual({
      ...initialReviewState,
      restored: true,
      drafts: {
        comments: [kept],
        texts: [
          { field: summary, text: 'Nearly' },
          { field: comment, text: 'new' },
        ],
      },
    })
  })
})

describe('the rest of a long thread', () => {
  const thread = makeReviewThread({ nextCommentsCursor: 'c1' })
  const later = makePullRequestComment({ id: 'later', body: 'It drains hourly.' })
  const more = ReviewMessage.ClickedMoreThreadComments({ threadId: thread.id, cursor: 'c1' })
  const read = ReviewMessage.SucceededReadThreadComments({
    threadId: thread.id,
    output: { _tag: 'Found', page: { comments: [later], nextCommentsCursor: null } },
  })

  it('follows the comments already read', () => {
    expect(threadCommentsOf(thread, after(initialReviewState, more, read).review)).toEqual({ comments: [...thread.comments, later], nextCommentsCursor: null })
  })

  it('drops a page that lands after the conversation was read again', () => {
    const reread = afterActivityRead(after(initialReviewState, more).review)
    expect(after(reread, read).review).toEqual(initialReviewState)
  })
})
