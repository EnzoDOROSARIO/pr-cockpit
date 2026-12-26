import type { View } from '@effect/ui'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { PullRequestActivity } from '../../domain/pull-request-activity.ts'
import type { ReactionReactors } from '../../domain/pull-request-reactors.ts'
import { makePullRequestActivity, makePullRequestComment, makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { PullRequestDetailPanel, ReadPullRequestPanelParams, WritePullRequestReview } from '../pull-request-detail/pull-request-detail-panel.ts'
import { gotReactorMessage, PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import { noReviewPermissions, reviewing } from '../pull-request-review/review-context.ts'
import { makeFoundDetailPage, settleActivityRead, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { ReadPullRequestReactors } from './reactor-commands.ts'
import { reactionSignatureOf, ReactorMessage } from './reactor-state.ts'
import { PlaceReactorBubble } from './reactor-view.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const detail = makePullRequestDetail({ number: 7 })
const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const inReactions = (subjectId: string | null, locator: Locator.Locator) =>
  Locator.inside(Locator.attr('data-pr-reactions', subjectId ?? 'description'), locator)
const bubble = (kind: 'reaction' | 'list') => Locator.attr('data-pr-reactor-bubble', kind)

const outerKeyOf = <Msg, R>(node: View.Node<Msg, R>, attr: string, value: string): string | undefined => {
  if (node._tag !== 'Element') {
    return undefined
  }
  if (node.children.some(child => child._tag === 'Element' && child.attrs[attr] === value)) {
    return node.elementKey
  }
  for (const child of node.children) {
    const found = outerKeyOf(child, attr, value)
    if (found !== undefined) {
      return found
    }
  }
  return undefined
}

const conversationScene = (activity: PullRequestActivity) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    const settled = settleDetailReads(s, { detail: makeFoundDetailPage(detail) })
    return settleActivityRead(settled.click(button('Conversation')), activity)
  })

type Scene = Effect.Success<ReturnType<typeof conversationScene>>

const hoverKeyOf = (s: Scene) => s.current.subscriptions().find(key => key.startsWith('reactor-hover:')) ?? ''
const escapeKeyOf = (s: Scene) => s.current.subscriptions().find(key => key.startsWith('reactor-escape:')) ?? ''
const outsideKeyOf = (s: Scene) => s.current.subscriptions().find(key => key.startsWith('reactor-outside:')) ?? ''
const reactorPending = (s: Scene) => s.pending.filter(entry => entry.command.name === 'pr-cockpit/ReadPullRequestReactors')

const hoverOver = (
  s: Scene,
  options: {
    readonly subjectId: string | null
    readonly content: 'thumbs-up' | 'heart' | 'rocket'
    readonly label: string
    readonly signature: string
  },
) => {
  const control = inReactions(options.subjectId, button(options.label))
  s.fire(control, 'mouseenter', { x: 0, y: 0 })
  s.subscription(
    hoverKeyOf(s),
    gotReactorMessage(
      ReactorMessage.HoverRested({
        subjectId: options.subjectId,
        content: options.content,
        signature: options.signature,
      }),
    ),
  )
    .expectMount(PlaceReactorBubble({}))
    .expect(bubble('reaction'))
    .toExist()
}

const loaded = (
  subjectId: string | null,
  reactions: ReadonlyArray<ReactionReactors>,
  options: { readonly pullRequest?: typeof target; readonly signature?: string } = {},
) =>
  gotReactorMessage(
    ReactorMessage.Loaded({
      pullRequest: options.pullRequest ?? target,
      subjectId,
      signature: options.signature ?? reactionSignatureOf(reactions),
      reactions,
    }),
  )

const failed = (subjectId: string | null, signature: string, pullRequest = target) =>
  gotReactorMessage(ReactorMessage.Failed({ pullRequest, subjectId, signature }))

describe('ReactorRow', () => {
  it.effect('shows reading and names on a hover rest, reads one remark once, reads nothing for a quick pass, and reads again when counts change', () =>
    Effect.gen(function* () {
      const reactions = [
        { content: 'thumbs-up' as const, count: 3, viewerHasReacted: false },
        { content: 'heart' as const, count: 2, viewerHasReacted: true },
      ]
      const activity = makePullRequestActivity({
        comments: [makePullRequestComment({ id: 'comment-1', reactions })],
      })
      const signature = reactionSignatureOf(reactions)
      const s = yield* conversationScene(activity)

      s.fire(inReactions('comment-1', button('Heart, 2')), 'mouseenter', { x: 0, y: 0 })
      expect(hoverKeyOf(s)).not.toBe('')
      s.fire(inReactions('comment-1', button('Heart, 2')), 'mouseleave', { x: 0, y: 0 })
      expect(hoverKeyOf(s)).toBe('')
      expect(reactorPending(s)).toEqual([])

      hoverOver(s, { subjectId: 'comment-1', content: 'thumbs-up', label: 'Thumbs up, 3', signature })
      s.expect(bubble('reaction')).toHaveText('Reading who reacted…')
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [
          { content: 'thumbs-up', count: 3, names: ['Ana', 'Bo', 'Chloé'] },
          { content: 'heart', count: 2, names: ['you', 'Grace'] },
        ]),
      )
      s.expect(bubble('reaction')).toHaveText('Ana, Bo and Chloé')
      s.expect(inReactions('comment-1', button('Thumbs up, 3'))).toHaveAttribute('aria-describedby', 'pr-reactor-names-remark-comment-1-thumbs-up')
      const describedBy = s.all(Locator.attr('data-pr-reactor-description', 'thumbs-up')).map(node => Locator.textOf(node))
      expect(describedBy).toEqual(['Ana, Bo and Chloé'])

      s.fire(inReactions('comment-1', button('Thumbs up, 3')), 'mouseleave', { x: 0, y: 0 })
      s.expect(bubble('reaction')).toBeAbsent()

      hoverOver(s, { subjectId: 'comment-1', content: 'heart', label: 'Heart, 2', signature })
      s.expect(bubble('reaction')).toHaveText('you and Grace')
      expect(reactorPending(s)).toEqual([])

      const changed = makePullRequestActivity({
        comments: [makePullRequestComment({ id: 'comment-1', reactions: [{ content: 'thumbs-up', count: 4, viewerHasReacted: false }] })],
      })
      s.subscription('refetch-signals', PullRequestDetailPanelMessage.SignalledRefetch({ reason: 'invalidated', pullRequest: target }))
      settleDetailReads(s, { detail: makeFoundDetailPage(detail), activity: changed })
      s.expect(bubble('reaction')).toBeAbsent()
      const signatureFour = reactionSignatureOf([{ content: 'thumbs-up', count: 4 }])
      hoverOver(s, { subjectId: 'comment-1', content: 'thumbs-up', label: 'Thumbs up, 4', signature: signatureFour })
      s.expect(bubble('reaction')).toHaveText('Reading who reacted…')
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature: signatureFour })).resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [{ content: 'thumbs-up', count: 4, names: ['you', 'Ana', 'Bo', 'Chloé'] }]),
      )
      s.expect(bubble('reaction')).toHaveText('you, Ana, Bo and Chloé')
    }),
  )

  it.effect('reads a failed remark again on the next focus or opening, and Try again reads again in the opened list', () =>
    Effect.gen(function* () {
      const reactions = [
        { content: 'thumbs-up' as const, count: 1, viewerHasReacted: false },
        { content: 'heart' as const, count: 2, viewerHasReacted: false },
      ]
      const activity = makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions })] })
      const signature = reactionSignatureOf(reactions)
      const s = yield* conversationScene(activity)

      s.focus(inReactions('comment-1', button('Thumbs up, 1')))
      s.expectMount(PlaceReactorBubble({}))
      s.expect(bubble('reaction')).toHaveText('Reading who reacted…')
      s.resolve(ReadPullRequestReactors, failed('comment-1', signature))
      s.expect(bubble('reaction')).toHaveText('Could not read who reacted.')
      expect(reactorPending(s)).toEqual([])
      s.blur(inReactions('comment-1', button('Thumbs up, 1')))
      s.expect(bubble('reaction')).toBeAbsent()

      s.focus(inReactions('comment-1', button('Thumbs up, 1')))
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        failed('comment-1', signature),
      )
      s.expect(bubble('reaction')).toHaveText('Could not read who reacted.')
      s.blur(inReactions('comment-1', button('Thumbs up, 1')))
      s.expect(bubble('reaction')).toBeAbsent()

      s.click(inReactions('comment-1', button('Who reacted')))
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        failed('comment-1', signature),
      )
      s.expect(Locator.inside(bubble('list'), Locator.text('Could not read who reacted.'))).toExist()
      s.expect(Locator.inside(bubble('list'), button('Try again'))).toExist()

      s.click(Locator.inside(bubble('list'), button('Try again'))).expectExact(
        ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature }),
      )
      s.expect(Locator.inside(bubble('list'), Locator.text('Reading who reacted…'))).toExist()
      s.resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [
          { content: 'thumbs-up', count: 1, names: ['you'] },
          { content: 'heart', count: 2, names: ['Ana', 'Bo'] },
        ]),
      )
      const lines = s.all(Locator.inside(bubble('list'), Locator.attr('data-pr-reactor-line'))).map(node => Locator.textOf(node))
      expect(lines).toEqual(['👍Thumbs up: you', '❤️Heart: Ana and Bo'])

      s.click(inReactions('comment-1', button('Who reacted')))
      s.expect(bubble('list')).toBeAbsent()

      s.click(inReactions('comment-1', button('Who reacted'))).expectMount(PlaceReactorBubble({}))
      expect(reactorPending(s)).toEqual([])
      expect(outsideKeyOf(s)).not.toBe('')
      expect(escapeKeyOf(s)).not.toBe('')
      s.subscription(escapeKeyOf(s), gotReactorMessage(ReactorMessage.Dismissed()))
      s.expect(bubble('list')).toBeAbsent()
    }),
  )

  it.effect('shows an answer with old counts, does not keep it, and reads again on the next opening', () =>
    Effect.gen(function* () {
      const reactions = [{ content: 'thumbs-up' as const, count: 2, viewerHasReacted: false }]
      const signature = reactionSignatureOf(reactions)
      const s = yield* conversationScene(makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions })] }))
      s.focus(inReactions('comment-1', button('Thumbs up, 2')))
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [{ content: 'thumbs-up', count: 3, names: ['you', 'Bo', 'Chloé'] }], { signature }),
      )
      s.expect(bubble('reaction')).toHaveText('you, Bo and Chloé')
      s.blur(inReactions('comment-1', button('Thumbs up, 2')))
      s.expect(bubble('reaction')).toBeAbsent()

      s.focus(inReactions('comment-1', button('Thumbs up, 2')))
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [{ content: 'thumbs-up', count: 2, names: ['you', 'Bo'] }]),
      )
      s.expect(bubble('reaction')).toHaveText('you and Bo')
    }),
  )

  it.effect('ignores answers for another pull request', () =>
    Effect.gen(function* () {
      const reactions = [{ content: 'thumbs-up' as const, count: 1, viewerHasReacted: false }]
      const signature = reactionSignatureOf(reactions)
      const s = yield* conversationScene(makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions })] }))
      s.focus(inReactions('comment-1', button('Thumbs up, 1')))
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [{ content: 'thumbs-up', count: 1, names: ['Someone'] }], { pullRequest: otherTarget }),
      )
      s.expect(bubble('reaction')).toHaveText('Reading who reacted…')

      const failedScene = yield* conversationScene(makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions })] }))
      failedScene.focus(inReactions('comment-1', button('Thumbs up, 1')))
      failedScene.expectMount(PlaceReactorBubble({}))
      failedScene.resolve(ReadPullRequestReactors, failed('comment-1', signature, otherTarget))
      failedScene.expect(bubble('reaction')).toHaveText('Reading who reacted…')
    }),
  )

  it.effect('shows the same bubble on keyboard focus, closes it on Escape, and reaches a reaction without the right to comment', () =>
    Effect.gen(function* () {
      const reactions = [{ content: 'thumbs-up' as const, count: 3, viewerHasReacted: false }]
      const signature = reactionSignatureOf(reactions)
      const readable = makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions })] })
      const focusScene = yield* conversationScene(readable)
      focusScene.focus(inReactions('comment-1', button('Thumbs up, 3')))
      focusScene.expectMount(PlaceReactorBubble({}))
      focusScene
        .expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature }))
        .resolve(ReadPullRequestReactors, loaded('comment-1', [{ content: 'thumbs-up', count: 3, names: ['Ana', 'Bo', 'Chloé'] }]))
      focusScene.expect(bubble('reaction')).toHaveText('Ana, Bo and Chloé')
      focusScene.subscription(escapeKeyOf(focusScene), gotReactorMessage(ReactorMessage.Dismissed()))
      focusScene.expect(bubble('reaction')).toBeAbsent()

      const readOnly = makePullRequestActivity({
        comments: [makePullRequestComment({ id: 'comment-1', reactions })],
        permissions: noReviewPermissions,
      })
      const readOnlyScene = yield* conversationScene(readOnly)
      readOnlyScene.expect(inReactions('comment-1', button('React'))).toBeAbsent()
      const reaction = inReactions('comment-1', HtmlLocator.role('img', { name: 'Thumbs up, 3' }))
      readOnlyScene.expect(reaction).toExist()
      readOnlyScene.expect(reaction).toHaveAttribute('tabindex', '0')
      readOnlyScene.focus(reaction)
      readOnlyScene.expectMount(PlaceReactorBubble({}))
      readOnlyScene.expect(bubble('reaction')).toHaveText('Reading who reacted…')
      readOnlyScene
        .resolve(ReadPullRequestReactors, loaded('comment-1', [{ content: 'thumbs-up', count: 3, names: ['Ana', 'Bo', 'Chloé'] }]))
        .expect(bubble('reaction'))
        .toHaveText('Ana, Bo and Chloé')
      readOnlyScene.expect(reaction).toHaveAttribute('aria-describedby', 'pr-reactor-names-remark-comment-1-thumbs-up')
      readOnlyScene.expect(Locator.attr('data-pr-reactor-description', 'thumbs-up')).toHaveText('Ana, Bo and Chloé')
    }),
  )

  it.effect('closes the bubble on a reaction press, then takes the reaction back as before', () =>
    Effect.gen(function* () {
      const reactions = [{ content: 'thumbs-up' as const, count: 2, viewerHasReacted: true }]
      const signature = reactionSignatureOf(reactions)
      const activity = makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions })] })
      const s = yield* conversationScene(activity)
      s.focus(inReactions('comment-1', button('Thumbs up, 2')))
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: 'comment-1', signature })).resolve(
        ReadPullRequestReactors,
        loaded('comment-1', [{ content: 'thumbs-up', count: 2, names: ['you', 'Bo'] }]),
      )
      s.expect(bubble('reaction')).toHaveText('you and Bo')

      const write = { _tag: 'SetReaction', subjectId: 'comment-1', content: 'thumbs-up', reacted: false } as const
      s.click(inReactions('comment-1', button('Thumbs up, 2')))
      s.expect(bubble('reaction')).toBeAbsent()
      s.expectExact(WritePullRequestReview.make({ pullRequest: target, write })).resolve(
        WritePullRequestReview,
        reviewing(ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Done' } })),
      )
      settleDetailReads(s, {
        detail: makeFoundDetailPage(detail),
        activity: makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1' })] }),
      })
      s.expect(inReactions('comment-1', Locator.attr('data-pr-reactions'))).toBeAbsent()
    }),
  )

  it.effect('reads the pull request’s own reactions, with subjectId null', () =>
    Effect.gen(function* () {
      const reactions = [{ content: 'rocket' as const, count: 1, viewerHasReacted: false }]
      const activity = makePullRequestActivity({ reactions })
      const s = yield* conversationScene(activity)
      const reaction = inReactions(null, button('Rocket, 1'))
      s.focus(reaction)
      s.expectMount(PlaceReactorBubble({}))
      s.expectExact(ReadPullRequestReactors.make({ pullRequest: target, subjectId: null, signature: reactionSignatureOf(reactions) })).resolve(
        ReadPullRequestReactors,
        loaded(null, [{ content: 'rocket', count: 1, names: ['you'] }]),
      )
      s.expect(bubble('reaction')).toHaveText('you')
      s.expect(reaction).toHaveAttribute('aria-describedby', 'pr-reactor-names-description-rocket')
    }),
  )

  it.effect('keeps the focus on 🚀 when 👍 goes, keying the outer reaction span and Who reacted wrapper', () =>
    Effect.gen(function* () {
      const thumbs = { content: 'thumbs-up' as const, count: 1, viewerHasReacted: false }
      const rocket = { content: 'rocket' as const, count: 1, viewerHasReacted: false }
      const s = yield* conversationScene(makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions: [thumbs, rocket] })] }))
      expect(outerKeyOf(s.current.view(), 'aria-label', 'Rocket, 1')).toBe('rocket')
      expect(outerKeyOf(s.current.view(), 'data-pr-reactors-toggle', 'remark:comment-1')).toBe('who-reacted')

      const onlyRocket = makePullRequestActivity({ comments: [makePullRequestComment({ id: 'comment-1', reactions: [rocket] })] })
      s.subscription('refetch-signals', PullRequestDetailPanelMessage.SignalledRefetch({ reason: 'invalidated', pullRequest: target }))
      settleDetailReads(s, { detail: makeFoundDetailPage(detail), activity: onlyRocket })
      s.expect(inReactions('comment-1', button('Thumbs up, 1'))).toBeAbsent()
      expect(outerKeyOf(s.current.view(), 'aria-label', 'Rocket, 1')).toBe('rocket')
      expect(outerKeyOf(s.current.view(), 'data-pr-reactors-toggle', 'remark:comment-1')).toBe('who-reacted')
    }),
  )

  it.effect('groups reactor reads by pull request and remark so two remarks are read at once', () =>
    Effect.gen(function* () {
      const one = [{ content: 'thumbs-up' as const, count: 1, viewerHasReacted: false }]
      const two = [{ content: 'heart' as const, count: 2, viewerHasReacted: false }]
      const s = yield* conversationScene(
        makePullRequestActivity({
          comments: [makePullRequestComment({ id: 'comment-1', reactions: one }), makePullRequestComment({ id: 'comment-2', reactions: two })],
        }),
      )
      hoverOver(s, { subjectId: 'comment-1', content: 'thumbs-up', label: 'Thumbs up, 1', signature: reactionSignatureOf(one) })
      hoverOver(s, { subjectId: 'comment-2', content: 'heart', label: 'Heart, 2', signature: reactionSignatureOf(two) })
      const pending = reactorPending(s)
      expect(pending).toHaveLength(2)
      expect(new Set(pending.map(entry => entry.command.groupKey)).size).toBe(2)
      s.resolve(ReadPullRequestReactors, loaded('comment-1', [{ content: 'thumbs-up', count: 1, names: ['you'] }]))
      s.resolve(ReadPullRequestReactors, loaded('comment-2', [{ content: 'heart', count: 2, names: ['Ana', 'Bo'] }]))
    }),
  )
})
