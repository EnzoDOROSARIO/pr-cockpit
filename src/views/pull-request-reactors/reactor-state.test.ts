import { describe, expect, it } from '@effect/vitest'
import { makePullRequestActivity, makePullRequestComment, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import {
  reactionSignatureOf,
  reactionSignaturesOf,
  readingCountsMatch,
  reactorNamesSentenceOf,
  reactorNamesTextOf,
  reactorsAfter,
  ReactorMessage,
} from './reactor-state.ts'
import type { ReactorTarget, ReactorsState } from './reactor-state.ts'

const pullRequest = makePullRequestTarget(7)
const otherPullRequest = makePullRequestTarget(8)
const signature = reactionSignatureOf([{ content: 'thumbs-up', count: 3 }])
const signatureFour = reactionSignatureOf([{ content: 'thumbs-up', count: 4 }])
const signatures = { 'remark:comment-1': signature }
const target = { subjectId: 'comment-1' as const, content: 'thumbs-up' as const, signature }
const targetFour = { ...target, signature: signatureFour }
const loaded = (options: {
  readonly pullRequest?: typeof pullRequest
  readonly subjectId?: string | null
  readonly signature?: string
  readonly count?: number
}) =>
  ReactorMessage.Loaded({
    pullRequest: options.pullRequest ?? pullRequest,
    subjectId: options.subjectId ?? 'comment-1',
    signature: options.signature ?? signature,
    reactions: [{ content: 'thumbs-up', count: options.count ?? 3, names: ['you', 'bo'] }],
  })

const hoverRested = (state: ReactorsState, rest: ReactorTarget = target) => {
  const started = reactorsAfter(state, ReactorMessage.HoverStarted(rest)).state
  return reactorsAfter(started, ReactorMessage.HoverRested(rest))
}

describe('reactorsAfter', () => {
  it('starts one read on rest with the row’s own signature, keeps the names for the same reactions, and reads again when counts change', () => {
    const opened = hoverRested(initial())
    expect(opened.reads).toEqual([{ subjectId: 'comment-1', signature }])
    expect(opened.state.open).toEqual({ _tag: 'Reaction', subjectId: 'comment-1', content: 'thumbs-up' })

    const loadedState = reactorsAfter(opened.state, loaded({}), signatures, pullRequest).state
    const left = reactorsAfter(loadedState, ReactorMessage.HoverLeft(target)).state
    const reopened = hoverRested(left)
    expect(reopened.reads).toEqual([])
    expect(reopened.state.readings['remark:comment-1']).toEqual({
      _tag: 'Found',
      signature,
      reactions: [{ content: 'thumbs-up', count: 3, names: ['you', 'bo'] }],
    })

    const changed = reactionSignaturesOf(
      makePullRequestActivity({
        comments: [makePullRequestComment({ id: 'comment-1', reactions: [{ content: 'thumbs-up', count: 4, viewerHasReacted: false }] })],
      }),
    )
    const afterChange = reactorsAfter(reopened.state, ReactorMessage.ReactionsChanged(), changed)
    expect(afterChange.state.readings).toEqual({})
    const reread = hoverRested(afterChange.state, targetFour)
    expect(reread.reads).toEqual([{ subjectId: 'comment-1', signature: signatureFour }])
  })

  it('reads nothing for a quick pass and closes only the bubble it belongs to', () => {
    const waiting = reactorsAfter(initial(), ReactorMessage.HoverStarted(target)).state
    const left = reactorsAfter(waiting, ReactorMessage.HoverLeft(target), signatures)
    expect(left.state.open).toBeNull()
    expect(left.state.hoverWaiting).toBeNull()
    expect(left.reads).toEqual([])

    const opened = hoverRested(waiting)
    const other = reactorsAfter(opened.state, ReactorMessage.Focused({ subjectId: 'comment-1', content: 'heart', signature }), signatures)
    expect(other.state.open).toEqual({ _tag: 'Reaction', subjectId: 'comment-1', content: 'heart' })
    const leftOther = reactorsAfter(other.state, ReactorMessage.HoverLeft(target), signatures)
    expect(leftOther.state.open).toEqual({ _tag: 'Reaction', subjectId: 'comment-1', content: 'heart' })
  })

  it('reads a failed remark again on the next hover or focus, while an open bubble does not loop', () => {
    const opened = hoverRested(initial())
    const failedStep = reactorsAfter(opened.state, ReactorMessage.Failed({ pullRequest, subjectId: 'comment-1', signature }), signatures, pullRequest)
    expect(failedStep.reads).toEqual([])
    const failed = failedStep.state
    expect(failed.readings['remark:comment-1']?._tag).toBe('Failed')

    const dismissed = reactorsAfter(failed, ReactorMessage.Dismissed(), signatures, pullRequest).state
    const reopened = hoverRested(dismissed)
    expect(reopened.reads).toEqual([{ subjectId: 'comment-1', signature }])
    expect(reopened.state.readings['remark:comment-1']?._tag).toBe('Reading')

    const focused = reactorsAfter(failed, ReactorMessage.Focused(target), signatures, pullRequest)
    expect(focused.reads).toEqual([{ subjectId: 'comment-1', signature }])

    const retried = reactorsAfter(failed, ReactorMessage.Retried({ subjectId: 'comment-1', signature }), signatures, pullRequest)
    expect(retried.reads).toEqual([{ subjectId: 'comment-1', signature }])
    expect(retried.state.readings['remark:comment-1']?._tag).toBe('Reading')

    const stillOpen = hoverRested(initial())
    expect(reactorsAfter(stillOpen.state, ReactorMessage.HoverRested(target), signatures).reads).toEqual([])
    expect(reactorsAfter(failed, ReactorMessage.HoverRested(target), signatures).reads).toEqual([])
  })

  it('keeps one bubble open at a time, closes it on Escape and on a reaction press, and toggles the list', () => {
    const focused = reactorsAfter(initial(), ReactorMessage.Focused(target), signatures).state
    const openedList = reactorsAfter(focused, ReactorMessage.ToggledList({ subjectId: 'comment-1', signature }), signatures).state
    expect(openedList.open).toEqual({ _tag: 'List', subjectId: 'comment-1' })
    expect(reactorsAfter(openedList, ReactorMessage.ToggledList({ subjectId: 'comment-1', signature }), signatures).state.open).toBeNull()

    const dismissed = reactorsAfter(openedList, ReactorMessage.Dismissed(), signatures).state
    expect(dismissed.open).toBeNull()
    expect(dismissed.focused).toEqual(target)

    const pressed = reactorsAfter(openedList, ReactorMessage.PressedReaction(), signatures).state
    expect(pressed.open).toBeNull()
    expect(pressed.focused).toBeNull()
  })

  it('ignores a late answer for a reading that changed in the meantime', () => {
    const opened = hoverRested(initial())
    const changed = reactionSignaturesOf(
      makePullRequestActivity({
        comments: [makePullRequestComment({ id: 'comment-1', reactions: [{ content: 'thumbs-up', count: 5, viewerHasReacted: false }] })],
      }),
    )
    const afterChange = reactorsAfter(opened.state, ReactorMessage.ReactionsChanged(), changed).state
    const late = reactorsAfter(afterChange, loaded({}), changed, pullRequest)
    expect(late.state.readings).toEqual({})
  })

  it('keeps a later comment’s reading and bubble when the activity has nothing to say about it', () => {
    const later = { subjectId: 'later-comment', content: 'heart' as const, signature: 'heart:2' }
    const opened = hoverRested(initial(), later)
    expect(opened.reads).toEqual([{ subjectId: 'later-comment', signature: 'heart:2' }])
    const changed = reactorsAfter(opened.state, ReactorMessage.ReactionsChanged(), signatures)
    expect(changed.state.open).toEqual({ _tag: 'Reaction', subjectId: 'later-comment', content: 'heart' })
    expect(changed.state.readings['remark:later-comment']?._tag).toBe('Reading')
    const loadedLater = reactorsAfter(
      changed.state,
      ReactorMessage.Loaded({
        pullRequest,
        subjectId: 'later-comment',
        signature: 'heart:2',
        reactions: [{ content: 'heart', count: 2, names: ['you', 'Bo'] }],
      }),
      signatures,
      pullRequest,
    ).state
    expect(loadedLater.readings['remark:later-comment']?._tag).toBe('Found')
  })

  it('shows an answer whose counts disagree with the row, and reads again on the next opening', () => {
    const opened = hoverRested(initial(), targetFour)
    const mismatched = reactorsAfter(opened.state, loaded({ signature: signatureFour, count: 3 }), signatures, pullRequest).state
    expect(mismatched.readings['remark:comment-1']).toMatchObject({ _tag: 'Found', signature: signatureFour })
    expect(mismatched.readings['remark:comment-1'] !== undefined && readingCountsMatch(mismatched.readings['remark:comment-1'])).toBe(false)
    expect(reactorsAfter(mismatched, ReactorMessage.HoverLeft(targetFour)).state.open).toBeNull()
    const again = hoverRested(mismatched, targetFour)
    expect(again.reads).toEqual([{ subjectId: 'comment-1', signature: signatureFour }])
  })

  it('ignores answers for another pull request', () => {
    const opened = hoverRested(initial())
    const wrongLoaded = reactorsAfter(opened.state, loaded({ pullRequest: otherPullRequest }), signatures, pullRequest)
    expect(wrongLoaded.state.readings['remark:comment-1']?._tag).toBe('Reading')
    const wrongFailed = reactorsAfter(
      opened.state,
      ReactorMessage.Failed({ pullRequest: otherPullRequest, subjectId: 'comment-1', signature }),
      signatures,
      pullRequest,
    )
    expect(wrongFailed.state.readings['remark:comment-1']?._tag).toBe('Reading')
    const right = reactorsAfter(opened.state, loaded({}), signatures, pullRequest)
    expect(right.state.readings['remark:comment-1']?._tag).toBe('Found')
  })

  it('writes the names as a sentence, and says how many more there are past the first 20 without a second and', () => {
    expect(reactorNamesSentenceOf(['Ana'])).toBe('Ana')
    expect(reactorNamesSentenceOf(['Ana', 'Bo'])).toBe('Ana and Bo')
    expect(reactorNamesSentenceOf(['Ana', 'Bo', 'Chloé'])).toBe('Ana, Bo and Chloé')
    expect(reactorNamesTextOf({ count: 23, names: ['a', 'b', 'c'] })).toBe('a, b, c and 20 more')
    const names = Array.from({ length: 20 }, (_, index) => `person-${index + 1}`)
    expect(reactorNamesTextOf({ count: 32, names })).toBe(`${names.join(', ')} and 12 more`)
    expect(reactorNamesTextOf({ count: 21, names: ['a', 'b', 'c', ...names.slice(3)] })).toBe(`${['a', 'b', 'c', ...names.slice(3)].join(', ')} and 1 more`)
  })
})

const initial = (): ReactorsState => ({ hoverWaiting: null, focused: null, open: null, readings: {} })
