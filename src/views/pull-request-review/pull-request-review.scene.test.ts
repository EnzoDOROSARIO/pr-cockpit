import { HtmlCommand } from '@effect/ui/html'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { IslandEvents } from '@notrecode/web-plugin'
import { DateTime, Effect } from 'effect'
import type { PullRequestFilesOutput } from '../../contracts/pull-request-files-contract.ts'
import type { PullRequestActivity } from '../../domain/pull-request-activity.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import type { PullRequestReviewWrite } from '../../domain/pull-request-review.ts'
import { ThreadId } from '../../domain/thread-pull-request-link.ts'
import type { LinkedThread } from '../../domain/thread-pull-request-link.ts'
import {
  makePullRequestActivity,
  makePullRequestComment,
  makePullRequestDetail,
  makePullRequestFile,
  makePullRequestTarget,
  makeReviewThread,
  makeSubmittedReview,
} from '../../testing/pull-request-fixtures.ts'
import { fixFindingPrompt } from '../pull-request-actions/thread-handoff.ts'
import {
  FindPullRequestReviewers,
  HighlightPullRequestFiles,
  PullRequestDetailPanel,
  ReadPullRequestActivity,
  ReadPullRequestFiles,
  ReadPullRequestPanelParams,
  ReadReviewThreadComments,
  RestoreReviewDrafts,
  WritePullRequestReview,
} from '../pull-request-detail/pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { PullRequestActivityUnreadable } from '../queries/get-pull-request-activity.ts'
import { makeFoundDetailPage, settleActivityRead, settleDetailReads, settleDraftsRestored } from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewDrafts } from './pull-request-review-message.ts'
import { reviewing } from './review-context.ts'

const target = makePullRequestTarget(7)
const seenHead = 'df52a2691ec8df8e545c0762920b09795c74d3d2'
const pushedHead = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567'
const detail = makePullRequestDetail({ number: 7, title: 'Add the merge queue', headSha: seenHead })
const queueMerges: LinkedThread = { threadId: ThreadId.make('t1'), title: 'Queue merges', linkedAt: DateTime.makeUnsafe('2026-12-13T09:00:00Z') }

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
/** The kit's dialogs count as hidden here: they show themselves as popovers only once the browser mounted them. */
const inDialog = (marker: string, role: 'button' | 'searchbox' | 'textbox', name: string) =>
  Locator.inside(Locator.attr(marker), HtmlLocator.role(role, { name, hidden: true }))
const inPicker = (role: 'button' | 'searchbox', name: string) => inDialog('data-pr-reviewer-picker', role, name)
const inSubmitDialog = (role: 'button' | 'textbox', name: string) => inDialog('data-pr-submit-review', role, name)
const submitForm = Locator.inside(Locator.attr('data-pr-submit-review'), Locator.tag('form'))
const shiftClick = { button: 0, x: 0, y: 0, shift: true, ctrl: false, alt: false, meta: false, pointerType: 'mouse' }
const textbox = (name: string) => HtmlLocator.role('textbox', { name })
const inThread = (id: string, locator: Locator.Locator) => Locator.inside(Locator.attr('data-pr-thread', id), locator)
const inRemark = (id: string, locator: Locator.Locator) => Locator.inside(Locator.attr('data-pr-remark', id), locator)

const written = (write: PullRequestReviewWrite) => WritePullRequestReview.make({ pullRequest: target, write })
const searchFor = (query: string) => FindPullRequestReviewers.make({ pullRequest: target, query })
const accepted = (write: PullRequestReviewWrite) => reviewing(ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Done' } }))
const focused = [HtmlCommand.Focus, { found: true }] as const

const panelScene = (threads: ReadonlyArray<LinkedThread> = []) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail), linkedThreads: threads })
  })

type PanelScene = Effect.Success<ReturnType<typeof panelScene>>

const conversationScene = (activity: PullRequestActivity, threads: ReadonlyArray<LinkedThread> = []) =>
  Effect.map(panelScene(threads), s => settleDraftsRestored(settleActivityRead(s.click(button('Conversation')), activity)))

const settleFilesRead = (s: PanelScene, files: ReadonlyArray<PullRequestFile> = [makePullRequestFile()]) => {
  const output: PullRequestFilesOutput = { _tag: 'Found', files: { files, truncated: false }, fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT) }
  return s
    .resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output }))
    .resolve(HighlightPullRequestFiles, PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones: {} }))
}

const filesScene = (
  options: { readonly activity?: PullRequestActivity; readonly drafts?: ReviewDrafts; readonly files?: ReadonlyArray<PullRequestFile> } = {},
) =>
  Effect.map(panelScene(), s =>
    settleFilesRead(settleDraftsRestored(settleActivityRead(s.click(button(/^Files changed/u)), options.activity), options.drafts), options.files),
  )

/** Reads everything again after a write, in the Conversation view. */
const settleConversationAgain = (s: PanelScene, activity: PullRequestActivity) =>
  settleActivityRead(settleDetailReads(s, { detail: makeFoundDetailPage(detail) }), activity)

const addedLine = { path: 'src/queue.ts', start: null, end: { side: 'new', line: 2 } } as const
const keptOnAddedLine: ReviewDrafts = { comments: [{ anchor: addedLine, quote: 'const open = true', body: 'Why open?' }], texts: [] }

describe('Pull request panel: conversation', () => {
  it.effect('shows comments, reviews and threads oldest first, with the lines each thread is on', () =>
    Effect.gen(function* () {
      const s = yield* panelScene()
      s.click(button('Conversation'))
        .expectExact(ReadPullRequestActivity.make({ pullRequest: target }), RestoreReviewDrafts.make({ pullRequest: target }))
        .expect(HtmlLocator.role('status', { name: 'Loading the conversation' }))
        .toExist()
      settleDraftsRestored(
        settleActivityRead(
          s,
          makePullRequestActivity({
            comments: [makePullRequestComment({ createdAt: '2026-12-13T12:00:00Z' })],
            reviews: [makeSubmittedReview({ state: 'changes-requested', body: 'One question.' })],
            threads: [makeReviewThread()],
          }),
        ),
      )

      expect(s.all(Locator.attr('data-pr-remark')).map(node => node.attrs?.['data-pr-remark'])).toEqual(['thread-comment-1', 'review-1', 'comment-1'])
      s.expect(Locator.attr('data-pr-verdict', 'changes-requested')).toExist()
      expect(s.all(inThread('thread-1', Locator.attr('data-diff-line'))).map(Locator.textOf)).toEqual([
        '11const size = 1',
        '2−const open = false',
        '2+const open = true',
      ])
      s.expect(HtmlLocator.role('region', { name: 'Thread on src/queue.ts, line 2' })).toExist()
    }),
  )

  it.effect('says why the conversation could not be read', () =>
    Effect.gen(function* () {
      const s = yield* panelScene()
      settleDraftsRestored(
        s.click(button('Conversation')).resolve(
          ReadPullRequestActivity,
          PullRequestDetailPanelMessage.FailedReadPullRequestActivity({
            failure: new PullRequestActivityUnreadable({ message: 'NOTREcode is not reachable' }),
          }),
        ),
      )
        .expect(HtmlLocator.role('alert'))
        .toHaveText('The conversation could not be read: NOTREcode is not reachable')
    }),
  )

  it.effect('comments on the pull request, then empties the box and reads the conversation again', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity())
      const box = textbox('Comment on the pull request')
      const write = { _tag: 'Comment', body: 'Nice queue.' } as const
      s.expect(button('Comment'))
        .toHaveAttribute('disabled', '')
        .type(box, 'Nice queue.')
        .click(button('Comment'))
        .expectExact(written(write))
        .expect(button('Commenting…'))
        .toHaveAttribute('aria-busy', 'true')
        .resolve(WritePullRequestReview, accepted(write))
      settleConversationAgain(s, makePullRequestActivity({ comments: [makePullRequestComment({ body: 'Nice queue.' })] }))
        .expect(box)
        .toHaveValue('')
        .expect(inRemark('comment-1', Locator.attr('data-pr-remark-body')))
        .toHaveText('Nice queue.')
    }),
  )

  it.effect('keeps what was written when the forge refuses it, and says why', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity())
      const box = textbox('Comment on the pull request')
      const write = { _tag: 'Comment', body: 'Nice queue.' } as const
      s.type(box, 'Nice queue.')
        .keydown(box, 'Enter', { meta: true })
        .expectExact(written(write))
        .resolve(
          WritePullRequestReview,
          reviewing(ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Blocked', message: 'The conversation is locked.' } })),
        )
        .expect(HtmlLocator.role('alert'))
        .toHaveText('The conversation is locked.')
        .expect(box)
        .toHaveValue('Nice queue.')
        .expectNone()
    }),
  )

  it.effect('replies to a thread and resolves it, which folds it', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity({ threads: [makeReviewThread()] }))
      const box = textbox('Reply to the thread on src/queue.ts, line 2')
      const reply = { _tag: 'Reply', threadId: 'thread-1', body: 'So that it drains.' } as const
      s.click(inThread('thread-1', button('Reply')))
        .resolve(...focused)
        .type(box, reply.body)
        .submit(Locator.attr('data-pr-review-form', 'Reply'))
        .expectExact(written(reply))
        .resolve(WritePullRequestReview, accepted(reply))
      settleConversationAgain(s, makePullRequestActivity({ threads: [makeReviewThread()] }))
        .expect(box)
        .toBeAbsent()

      const resolve = { _tag: 'SetThreadResolved', threadId: 'thread-1', resolved: true } as const
      s.click(button('Resolve')).expectExact(written(resolve)).resolve(WritePullRequestReview, accepted(resolve))
      settleConversationAgain(s, makePullRequestActivity({ threads: [makeReviewThread({ isResolved: true })] }))
        .expect(inThread('thread-1', Locator.attr('aria-expanded')))
        .toHaveAttribute('aria-expanded', 'false')
        .expect(Locator.attr('data-pr-thread-resolved'))
        .toExist()
        .click(inThread('thread-1', Locator.attr('aria-expanded')))
        .expect(button('Reopen'))
        .toExist()
    }),
  )

  it.effect('loads the rest of a long thread', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity({ threads: [makeReviewThread({ nextCommentsCursor: 'c1' })] }))
      const page = { comments: [makePullRequestComment({ id: 'later', body: 'It drains hourly.' })], nextCommentsCursor: null }
      s.click(button('Load more comments'))
        .expectExact(ReadReviewThreadComments.make({ pullRequest: target, threadId: 'thread-1', cursor: 'c1' }))
        .resolve(ReadReviewThreadComments, reviewing(ReviewMessage.SucceededReadThreadComments({ threadId: 'thread-1', output: { _tag: 'Found', page } })))
        .expect(inThread('thread-1', Locator.attr('data-pr-remark', 'later')))
        .toExist()
        .expect(button('Load more comments'))
        .toBeAbsent()
    }),
  )

  it.effect('edits the viewer’s own comments only', () =>
    Effect.gen(function* () {
      const mine = makePullRequestComment({ id: 'mine', body: 'Frist', viewerCanEdit: true })
      const s = yield* conversationScene(makePullRequestActivity({ comments: [makePullRequestComment(), mine] }))
      const write = { _tag: 'EditComment', commentId: 'mine', place: 'conversation', body: 'First' } as const
      s.expect(inRemark('comment-1', button('Edit')))
        .toBeAbsent()
        .click(inRemark('mine', button('Edit')))
        .resolve(...focused)
        .expect(textbox('Edit your comment'))
        .toHaveValue('Frist')
        .type(textbox('Edit your comment'), 'First')
        .click(button('Save'))
        .expectExact(written(write))
        .resolve(WritePullRequestReview, accepted(write))
      settleConversationAgain(s, makePullRequestActivity({ comments: [{ ...mine, body: 'First' }] }))
        .expect(textbox('Edit your comment'))
        .toBeAbsent()
    }),
  )

  it.effect('takes a reaction back, and adds one', () =>
    Effect.gen(function* () {
      const reacted = makePullRequestComment({ reactions: [{ content: 'heart', count: 2, viewerHasReacted: true }] })
      const s = yield* conversationScene(makePullRequestActivity({ comments: [reacted] }))
      const takeBack = { _tag: 'SetReaction', subjectId: 'comment-1', content: 'heart', reacted: false } as const
      s.expect(button('Heart, 2'))
        .toHaveAttribute('aria-pressed', 'true')
        .click(button('Heart, 2'))
        .expectExact(written(takeBack))
        .resolve(WritePullRequestReview, accepted(takeBack))
      settleConversationAgain(s, makePullRequestActivity({ comments: [makePullRequestComment()] }))

      const add = { _tag: 'SetReaction', subjectId: null, content: 'rocket', reacted: true } as const
      s.click(Locator.inside(Locator.attr('data-pr-reactions', 'description'), button('React')))
        .click(button('React with rocket'))
        .expectExact(written(add))
        .resolve(WritePullRequestReview, accepted(add))
      settleConversationAgain(s, makePullRequestActivity())
    }),
  )

  it.effect('offers nothing to write where the viewer may not', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(
        makePullRequestActivity({
          comments: [makePullRequestComment()],
          threads: [makeReviewThread({ viewerCanReply: false, viewerCanToggleResolved: false })],
          permissions: { comment: false, verdicts: [], requestReviewers: false, approvalCounts: false },
        }),
      )
      expect(s.all(Locator.tag('textarea'))).toEqual([])
      for (const name of ['React', 'Reply', 'Resolve', 'Choose reviewers', 'Review the changes', 'Fix in thread']) {
        s.expect(button(name)).toBeAbsent()
      }
    }),
  )

  it.effect('puts a prompt about one thread in the linked thread’s message box, sending nothing', () =>
    Effect.gen(function* () {
      const thread = makeReviewThread()
      const s = yield* conversationScene(makePullRequestActivity({ threads: [thread] }), [queueMerges])
      const prompt = fixFindingPrompt(detail, {
        url: thread.comments[0]?.url ?? null,
        place: 'src/queue.ts, line 2',
        diffHunk: thread.diffHunk,
        comments: thread.comments,
      })
      s.click(button('Fix in thread'))
        .emitted(
          IslandEvents.RunCommand({ command: 'thread.open', input: { threadId: 't1', title: 'Queue merges' } }),
          IslandEvents.RunCommand({ command: 'composer.type', input: { text: prompt } }),
        )
        .expect(inThread('thread-1', HtmlLocator.role('status')))
        .toHaveText('Prompt put in the message box of “Queue merges”: review it there, then send it.')
        .expectNone()
    }),
  )

  it.effect('finds a reviewer and requests their review', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity())
      const grace = { login: 'grace', kind: 'person', name: 'Grace', avatarUrl: null, isRequested: false } as const
      const found = (isRequested: boolean) =>
        reviewing(ReviewMessage.SucceededFindReviewers({ output: { _tag: 'Found', reviewers: { candidates: [{ ...grace, isRequested }], truncated: false } } }))
      s.click(button('Choose reviewers'))
        .expectExact(searchFor(''))
        .resolve(FindPullRequestReviewers, found(false))
        .type(inPicker('searchbox', 'Search people and teams'), 'gra')
        .expectExact(searchFor('gra'))
        .resolve(FindPullRequestReviewers, found(false))

      const write = { _tag: 'SetReviewerRequested', reviewer: { login: 'grace', kind: 'person' }, requested: true } as const
      s.click(inPicker('button', 'Request a review from grace')).expectExact(written(write)).resolve(WritePullRequestReview, accepted(write))
      settleConversationAgain(s, makePullRequestActivity())
        .resolve(FindPullRequestReviewers, found(true))
        .expect(inPicker('button', 'Remove the review request to grace'))
        .toExist()
    }),
  )
})

describe('Pull request panel: review of the diff', () => {
  it.effect('shows each thread under its line, and an outdated one apart', () =>
    Effect.gen(function* () {
      const s = yield* filesScene({
        activity: makePullRequestActivity({ threads: [makeReviewThread(), makeReviewThread({ id: 'gone', line: null, isOutdated: true })] }),
      })
      s.expect(Locator.inside(Locator.attr('data-diff-under-line'), Locator.attr('data-pr-thread', 'thread-1')))
        .toExist()
        .expect(Locator.inside(Locator.attr('data-diff-leftovers'), Locator.attr('data-pr-thread', 'gone')))
        .toExist()
        .expect(Locator.attr('data-diff-comments'))
        .toHaveAttribute('data-diff-comments', '2')
    }),
  )

  it.effect('keeps a comment written on lines until the review is submitted with it', () =>
    Effect.gen(function* () {
      const s = yield* filesScene()
      s.click(button('Comment on removed line 2'))
        .resolve(...focused)
        .type(textbox('Comment on removed line 2'), 'Why open?')
        .fire(button('Comment on line 2'), 'click', shiftClick)
        .resolve(...focused)
        .expect(textbox('Comment on lines removed 2 to 2'))
        .toHaveValue('Why open?')
        .expect(Locator.attr('data-pr-review-form', 'Line'))
        .toHaveText(/On lines removed 2 to 2$/u)
        .click(button('Add to review'))
        .expectNone()
        .expect(Locator.attr('data-pr-kept-comment', 'placed'))
        .toExist()
        .expect(Locator.attr('data-pr-review-bar'))
        .toHaveAttribute('data-pr-review-bar', '1')

      const write = {
        _tag: 'SubmitReview',
        verdict: 'request-changes',
        body: 'One question.',
        comments: [{ anchor: { path: 'src/queue.ts', start: { side: 'old', line: 2 }, end: { side: 'new', line: 2 } }, body: 'Why open?' }],
        expectedHeadSha: seenHead,
      } as const
      s.click(Locator.inside(Locator.attr('data-pr-review-bar'), button('Submit review')))
        .change(Locator.attr('value', 'request-changes'), { checked: true })
        .type(inSubmitDialog('textbox', 'Review summary'), 'One question.')
        .submit(submitForm)
        .expectExact(written(write))
        .resolve(WritePullRequestReview, accepted(write))
      settleFilesRead(settleConversationAgain(s, makePullRequestActivity()))
        .expect(Locator.attr('data-pr-submit-review'))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-kept-comment'))
        .toBeAbsent()
    }),
  )

  it.effect('refuses a review of commits that are no longer the head, and loads the new ones without losing the drafts', () =>
    Effect.gen(function* () {
      const s = yield* filesScene({ drafts: keptOnAddedLine })
      const submit = inSubmitDialog('button', 'Submit review')
      const write = {
        _tag: 'SubmitReview',
        verdict: 'comment',
        body: '',
        comments: [{ anchor: addedLine, body: 'Why open?' }],
        expectedHeadSha: seenHead,
      } as const
      s.click(button('Submit review'))
        .submit(submitForm)
        .expectExact(written(write))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'HeadMoved', headSha: pushedHead } })))
        .expect(Locator.attr('data-pr-review-problem'))
        .toHaveText('New commits were pushed since you read this diff.')
        .click(inSubmitDialog('button', 'Load new commits'))
        .expect(submit)
        .toHaveAttribute('disabled', '')

      const pushed = makePullRequestFile({ patch: '@@ -1,2 +1,2 @@\n const size = 1\n-const open = false\n+const open = null' })
      // The detail tells the push, which reads the diff again: the first answer to land is the one that is dropped.
      settleDetailReads(s, { detail: makeFoundDetailPage({ ...detail, headSha: pushedHead }) })
      settleFilesRead(settleActivityRead(s), [pushed])
        .expect(Locator.inside(Locator.attr('data-pr-submit-review'), Locator.attr('data-pr-kept-comment')))
        .toHaveAttribute('data-pr-kept-comment', 'changed')
        .submit(submitForm)
        .expectExact(written({ ...write, expectedHeadSha: pushedHead }))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.FailedWriteReview({ write, message: 'NOTREcode is not reachable' })))
    }),
  )

  it.effect('blocks a review holding a comment on lines the diff no longer shows, until it is removed', () =>
    Effect.gen(function* () {
      const s = yield* filesScene({ drafts: keptOnAddedLine, files: [makePullRequestFile({ path: 'src/other.ts' })] })
      const submit = inSubmitDialog('button', 'Submit review')
      s.expect(HtmlLocator.role('region', { name: 'Your comments on files no longer in this diff' }))
        .toExist()
        .click(Locator.inside(Locator.attr('data-pr-review-bar'), button('Submit review')))
        .change(Locator.attr('value', 'approve'), { checked: true })
        .expect(submit)
        .toBeDisabled()
        .click(inSubmitDialog('button', 'Remove the comment on src/queue.ts, line 2'))
        .expect(submit)
        .toBeDisabled(false)
    }),
  )

  it.effect('gives the author of the pull request no verdict but a comment, and says when an approval does not count', () =>
    Effect.gen(function* () {
      const permissions = { comment: true, requestReviewers: true, approvalCounts: false }
      const own = yield* filesScene({ activity: makePullRequestActivity({ permissions: { ...permissions, verdicts: ['comment'] } }) })
      own.click(button('Submit review'))
      expect(own.all(Locator.attr('name', 'pull-request-review-verdict')).map(node => node.attrs?.['value'])).toEqual(['comment'])

      const outside = yield* filesScene({ activity: makePullRequestActivity({ permissions: { ...permissions, verdicts: ['comment', 'approve'] } }) })
      outside
        .click(button('Submit review'))
        .change(Locator.attr('value', 'approve'), { checked: true })
        .expect(Locator.attr('data-pr-approval-advisory'))
        .toExist()
    }),
  )
})
