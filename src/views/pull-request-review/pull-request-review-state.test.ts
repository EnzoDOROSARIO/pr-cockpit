import { describe, expect, it } from '@effect/vitest'
import { COMMENT_MAX_LENGTH } from '../../domain/pull-request-review.ts'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import { makePullRequestActivity, makePullRequestComment, makePullRequestFile, makeReviewThread } from '../../testing/pull-request-fixtures.ts'
import { noReviewDrafts } from './review-drafts-change.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { KeptComment, ReviewField } from './pull-request-review-message.ts'
import {
  afterActivityRead,
  fieldTextOf,
  initialReviewState,
  reviewAfter,
  submissionStandingOf,
  taskOf,
  threadCommentsOf,
  unansweredWriteOf,
  verdictInForce,
} from './pull-request-review-state.ts'
import type { PullRequestReviewState, ReviewAsk, ReviewFacts } from './pull-request-review-state.ts'

const facts: ReviewFacts = {
  headSha: 'aaaa',
  verdicts: ['comment', 'approve', 'request-changes'],
  diff: { _tag: 'Read', files: [makePullRequestFile()] },
  newCommits: 'none',
}

const anchor: ReviewAnchor = { path: 'src/queue.ts', start: null, end: { side: 'new', line: 2 } }
const kept: KeptComment = { anchor, quote: { before: 'const open = false', lines: ['const open = true'], after: null }, body: 'Why open?' }
const line: ReviewField = { _tag: 'Line', anchor, quote: kept.quote }
const summary: ReviewField = { _tag: 'Summary' }
const comment: ReviewField = { _tag: 'Comment' }

const withDrafts = (drafts: Partial<PullRequestReviewState['drafts']>): PullRequestReviewState => ({
  ...initialReviewState,
  drafts: { ...initialReviewState.drafts, ...drafts },
})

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
      unanswered: [],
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

describe('one draft per place in the diff', () => {
  const said = ReviewMessage.SubmittedField({ field: line })
  const typed = (text: string) => ReviewMessage.TypedText({ field: line, text })
  const elsewhere: KeptComment = { ...kept, anchor: { ...anchor, end: { side: 'old', line: 2 } } }

  it('replaces the comment kept there when another is saved at the same place', () => {
    const saved = after(withDrafts({ comments: [elsewhere] }), typed('Why open?'), said, typed('Why now?'), said).review
    expect(saved.drafts).toEqual({ comments: [elsewhere, { ...kept, body: 'Why now?' }], texts: [], unanswered: [] })
    expect(submissionStandingOf(saved, facts)).toMatchObject({ submission: { comments: [{ anchor: elsewhere.anchor }, { anchor, body: 'Why now?' }] } })
  })

  it('stretches onto no place another comment is being written at', () => {
    const to: ReviewAnchor = { ...anchor, start: { side: 'new', line: 1 } }
    const writing = withDrafts({
      texts: [
        { field: line, text: 'One line' },
        { field: { ...line, anchor: to }, text: 'Both lines' },
      ],
    })
    expect(after(writing, ReviewMessage.StretchedLines({ from: anchor, to, quote: kept.quote })).review).toBe(writing)
  })

  it('restores no second comment where one was kept meanwhile', () => {
    const stored = { ...noReviewDrafts, comments: [{ ...kept, body: 'Stored' }, elsewhere] }
    const restored = after(withDrafts({ comments: [kept] }), ReviewMessage.RestoredDrafts({ drafts: stored, setAsideAs: null })).review
    expect(restored.drafts.comments).toEqual([elsewhere, kept])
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
    expect(loaded.asks).toEqual([{ _tag: 'LoadNewCommits' }])
    expect(taskOf(loaded.review, 'summary')).toBeNull()
  })

  it('clears only what the submitted review held', () => {
    const later: KeptComment = { ...kept, anchor: { ...anchor, end: { side: 'old', line: 2 } }, quote: kept.quote }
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

describe('a write without an answer', () => {
  const write = { _tag: 'Comment', body: 'Hello' } as const
  const sent = after(initialReviewState, ReviewMessage.TypedText({ field: comment, text: 'Hello' }), ReviewMessage.SubmittedField({ field: comment })).review
  const reopened = after(initialReviewState, ReviewMessage.RestoredDrafts({ drafts: sent.drafts, setAsideAs: null })).review

  it('is marked before it leaves, and is not sent again by itself', () => {
    expect(sent.drafts).toEqual({ comments: [], texts: [{ field: comment, text: 'Hello' }], unanswered: [write] })
    expect(unansweredWriteOf(sent, 'comment')).toBeNull()
    expect(unansweredWriteOf(reopened, 'comment')).toEqual(write)
    expect(after(reopened, ReviewMessage.SubmittedField({ field: comment })).asks).toEqual([])
  })

  it('leaves once the person says it arrived, and can be sent again once they say it did not', () => {
    const there = after(reopened, ReviewMessage.ToldWhetherSent({ taskKey: 'comment', sent: true }))
    expect(there.asks).toEqual([{ _tag: 'ReadAgain' }])
    expect(there.review.drafts).toEqual(noReviewDrafts)

    const notThere = after(reopened, ReviewMessage.ToldWhetherSent({ taskKey: 'comment', sent: false }))
    expect(notThere.review.drafts).toEqual({ ...noReviewDrafts, texts: [{ field: comment, text: 'Hello' }] })
    expect(after(notThere.review, ReviewMessage.SubmittedField({ field: comment })).asks).toEqual([{ _tag: 'Write', write }])
  })

  it('stays marked when the answer is lost or unsure, and not when the forge refuses', () => {
    const lost = after(sent, ReviewMessage.FailedWriteReview({ write, message: 'The connection closed' })).review
    const unsure = after(sent, ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Unconfirmed', message: 'GitHub timed out' } })).review
    expect([lost, unsure].map(review => unansweredWriteOf(review, 'comment'))).toEqual([write, write])

    const refused = after(sent, ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Blocked', message: 'No' } })).review
    expect(refused.drafts).toEqual({ ...noReviewDrafts, texts: [{ field: comment, text: 'Hello' }] })
  })

  it('still waits for its answer when its field is put away meanwhile, and comes back if refused', () => {
    const reply: ReviewField = { _tag: 'Reply', threadId: 'thread-1' }
    const away = after(
      initialReviewState,
      ReviewMessage.OpenedField({ field: reply, text: 'Because' }),
      ReviewMessage.SubmittedField({ field: reply }),
      ReviewMessage.ClosedField({ field: reply }),
    ).review
    const reply1 = { _tag: 'Reply', threadId: 'thread-1', body: 'Because' } as const
    expect(away.drafts).toEqual({ ...noReviewDrafts, unanswered: [reply1] })
    const refused = after(away, ReviewMessage.SucceededWriteReview({ write: reply1, output: { _tag: 'Blocked', message: 'No' } })).review
    expect(refused.drafts).toEqual({ ...noReviewDrafts, texts: [{ field: reply, text: 'Because' }] })
  })
})

const submissionOf = (state: PullRequestReviewState, now: ReviewFacts) => {
  const standing = submissionStandingOf(state, now)
  return standing._tag === 'Ready' ? standing.submission : standing.block._tag
}

describe('submissionStandingOf', () => {
  const review = withDrafts({ comments: [kept] })

  it('sends a review with comments alone, but changes are requested in words', () => {
    expect(submissionOf(review, facts)).toMatchObject({ verdict: 'comment', body: '', expectedHeadSha: 'aaaa' })
    expect(submissionOf({ ...review, verdict: 'request-changes' }, facts)).toBe('SummaryMissing')
    expect(submissionOf(initialReviewState, facts)).toBe('SummaryMissing')
    expect(submissionOf({ ...initialReviewState, verdict: 'approve' }, facts)).toMatchObject({ verdict: 'approve', comments: [] })
  })

  it('sends nothing on a diff that is not read, or that no longer shows a commented line', () => {
    expect(submissionOf(review, { ...facts, diff: { _tag: 'Reading' } })).toBe('DiffReading')
    expect(submissionOf(review, { ...facts, diff: { _tag: 'Unreadable' } })).toBe('DiffUnreadable')
    expect(submissionOf(review, { ...facts, headSha: null })).toBe('CommitUnknown')
    expect(submissionOf(review, { ...facts, diff: { _tag: 'Read', files: [] } })).toBe('LinesMissing')
  })

  it('says a summary the forge would refuse is too long, and that nobody may review a locked pull request', () => {
    const long = withDrafts({ texts: [{ field: summary, text: 'x'.repeat(COMMENT_MAX_LENGTH + 1) }] })
    expect(submissionOf(long, facts)).toBe('SummaryTooLong')
    expect(submissionOf(review, { ...facts, verdicts: [] })).toBe('NoVerdict')
  })

  it('is kept back by a change to a kept comment, but not by one that reads the same nor by a new comment', () => {
    const editing = (text: string) => ({ ...review, drafts: { ...review.drafts, texts: [{ field: line, text }] } })
    expect(submissionOf(editing('Why open now?'), facts)).toBe('UnsavedEdit')
    expect(submissionOf(editing(''), facts)).toBe('UnsavedEdit')
    expect(submissionOf(editing(kept.body), facts)).toMatchObject({ comments: [{ body: kept.body }] })
    const elsewhere = { ...line, anchor: { ...anchor, end: { side: 'new', line: 1 } } } as const
    expect(submissionOf({ ...review, drafts: { ...review.drafts, texts: [{ field: elsewhere, text: 'New' }] } }, facts)).toMatchObject({ verdict: 'comment' })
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
      unanswered: [],
    }
    expect(after(typed, ReviewMessage.RestoredDrafts({ drafts, setAsideAs: null })).review).toEqual({
      ...initialReviewState,
      restored: true,
      kept: drafts,
      drafts: {
        comments: [kept],
        texts: [
          { field: summary, text: 'Nearly' },
          { field: comment, text: 'new' },
        ],
        unanswered: [],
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
    cursor: 'c1',
    output: { _tag: 'Found', page: { comments: [later], nextCommentsCursor: null } },
  })

  it('follows the comments already read', () => {
    expect(threadCommentsOf(thread, after(initialReviewState, more, read).review)).toEqual({ comments: [...thread.comments, later], nextCommentsCursor: null })
  })

  it('drops a page that lands after the conversation was read again', () => {
    const moved = makePullRequestActivity({ threads: [{ ...thread, nextCommentsCursor: 'c2' }] })
    const reread = afterActivityRead(after(initialReviewState, more).review, moved)
    expect(reread.asks).toEqual([{ _tag: 'ReadThreadComments', threadId: thread.id, cursor: 'c2' }])
    expect(after(reread.review, read)).toEqual({ review: reread.review, asks: [] })
  })

  it('goes with its thread, and once the first page holds it all', () => {
    const opened = after(initialReviewState, more, read).review
    expect(afterActivityRead(opened, makePullRequestActivity({ threads: [] }))).toEqual({ review: initialReviewState, asks: [] })
    const whole = makePullRequestActivity({ threads: [{ ...thread, nextCommentsCursor: null }] })
    expect(afterActivityRead(opened, whole)).toEqual({ review: initialReviewState, asks: [] })
  })
})
