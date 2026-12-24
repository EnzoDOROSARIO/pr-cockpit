import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { makePullRequestActivity, makePullRequestComment, makeReviewThread, makeSubmittedReview } from '../testing/pull-request-fixtures.ts'
import { conversationEntriesOf } from './pull-request-activity.ts'
import { isReviewWorthSending, PullRequestReviewWrite } from './pull-request-review.ts'

describe('isReviewWorthSending', () => {
  it.each([
    { verdict: 'approve', body: '', comments: [], worth: true },
    { verdict: 'comment', body: ' ', comments: [], worth: false },
    { verdict: 'comment', body: '', comments: ['one'], worth: true },
    { verdict: 'request-changes', body: '', comments: ['one'], worth: false },
    { verdict: 'request-changes', body: 'Split it.', comments: [], worth: true },
  ] as const)('$verdict with "$body" and $comments.length comments: $worth', ({ worth, ...review }) => {
    expect(isReviewWorthSending(review)).toBe(worth)
  })
})

describe('PullRequestReviewWrite', () => {
  const decodes = Schema.is(PullRequestReviewWrite)
  const comment = { anchor: { path: 'a.ts', start: null, end: { side: 'new', line: 3 } }, body: 'Why?' }
  const review = { _tag: 'SubmitReview', verdict: 'comment', body: '', expectedHeadSha: 'abc' }

  it('refuses a blank comment', () => {
    expect(decodes({ _tag: 'Comment', body: '  \n' })).toBe(false)
  })

  it('refuses two inline comments at one place of the diff', () => {
    expect(decodes({ ...review, comments: [comment, { ...comment, anchor: { ...comment.anchor, end: { side: 'old', line: 3 } } }] })).toBe(true)
    expect(decodes({ ...review, comments: [comment, { ...comment, body: 'Again' }] })).toBe(false)
  })
})

describe('conversationEntriesOf', () => {
  it('orders everything by time, and leaves out a review that only carries its threads', () => {
    const entries = conversationEntriesOf(
      makePullRequestActivity({
        comments: [makePullRequestComment({ createdAt: '2026-12-13T12:00:00Z' })],
        reviews: [makeSubmittedReview({ createdAt: '2026-12-13T11:00:00Z' }), makeSubmittedReview({ id: 'silent', state: 'commented', body: '' })],
        threads: [makeReviewThread()],
      }),
    )
    expect(entries.map(entry => entry._tag)).toEqual(['Thread', 'Review', 'Comment'])
  })
})
