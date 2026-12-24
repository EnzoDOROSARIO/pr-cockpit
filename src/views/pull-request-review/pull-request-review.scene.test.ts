import { HtmlCommand } from '@effect/ui/html'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { IslandEvents } from '@notrecode/web-plugin'
import { DateTime, Effect } from 'effect'
import { parseUnifiedPatch } from '../../domain/unified-patch.ts'
import { quotedLinesAt } from '../../domain/diff-placement.ts'
import type { PullRequestFilesOutput } from '../../contracts/pull-request-files-contract.ts'
import type { PullRequestActivity } from '../../domain/pull-request-activity.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import type { PullRequestReviewWrite } from '../../domain/pull-request-review.ts'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { ThreadId } from '../../domain/thread-pull-request-link.ts'
import type { LinkedThread } from '../../domain/thread-pull-request-link.ts'
import {
  FIXTURE_HEAD_SHA,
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
  ReadPullRequestDetail,
  ReadPullRequestFiles,
  ReadPullRequestPanelParams,
  ReadReviewThreadComments,
  RefreshPullRequest,
  RestoreReviewDrafts,
  WritePullRequestReview,
} from '../pull-request-detail/pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { PullRequestActivityUnreadable } from '../queries/get-pull-request-activity.ts'
import { PullRequestFilesUnreadable } from '../queries/get-pull-request-files.ts'
import type { PullRequestDetailPage } from '../queries/get-pull-request-detail.ts'
import {
  makeDetailOutcomePage,
  makeFoundDetailPage,
  settleActivityRead,
  settleDetailReads,
  settleDraftsRestored,
} from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { noReviewDrafts } from './review-drafts-change.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewDrafts } from './pull-request-review-message.ts'
import { reviewing } from './review-context.ts'

const target = makePullRequestTarget(7)
const seenHead = FIXTURE_HEAD_SHA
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

const panelSceneOf = (shown: PullRequestDetail, threads: ReadonlyArray<LinkedThread> = []) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(shown), linkedThreads: threads })
  })

const panelScene = (threads: ReadonlyArray<LinkedThread> = []) => panelSceneOf(detail, threads)

type PanelScene = Effect.Success<ReturnType<typeof panelScene>>

const verdictsOf = (s: PanelScene) => {
  const verdict = Locator.attr('data-pr-verdict')
  const said = s.all(Locator.inside(verdict, Locator.tag('article'))).map(node => node.attrs?.['aria-label'])
  return s.all(verdict).map((node, index) => [said[index], node.attrs?.['data-pr-verdict-freshness']])
}

const conversationScene = (activity: PullRequestActivity, threads: ReadonlyArray<LinkedThread> = []) =>
  Effect.map(panelScene(threads), s => settleDraftsRestored(settleActivityRead(s.click(button('Conversation')), activity)))

const filesReadAt = (headSha: string, files: ReadonlyArray<PullRequestFile>) => {
  const output: PullRequestFilesOutput = { _tag: 'Found', files: { headSha, files, truncated: false }, fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT) }
  return PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output })
}

const settleFilesRead = (s: PanelScene, files: ReadonlyArray<PullRequestFile> = [makePullRequestFile()], headSha = seenHead) =>
  s
    .resolve(ReadPullRequestFiles, filesReadAt(headSha, files))
    .resolve(HighlightPullRequestFiles, PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones: {} }))

const filesScene = (
  options: { readonly activity?: PullRequestActivity; readonly drafts?: ReviewDrafts; readonly files?: ReadonlyArray<PullRequestFile> } = {},
) =>
  Effect.map(panelScene(), s =>
    settleFilesRead(settleDraftsRestored(settleActivityRead(s.click(button(/^Files changed/u)), options.activity), options.drafts), options.files),
  )

const settleConversationAgain = (s: PanelScene, activity: PullRequestActivity) =>
  settleActivityRead(settleDetailReads(s, { detail: makeFoundDetailPage(detail) }), activity)

const pushedDetail = { ...detail, headSha: pushedHead }
const pushedActivity = makePullRequestActivity({ headSha: pushedHead })
const pushedFile = makePullRequestFile({ patch: '@@ -1,2 +1,2 @@\n const size = 1\n-const open = false\n+const open = null' })
const approval = { _tag: 'SubmitReview', verdict: 'approve', body: '', comments: [], expectedHeadSha: seenHead } as const
const newCommitsNotice = Locator.attr('data-pr-new-commits')

const keepDrafts = (s: PanelScene) => s.current.subscriptions().find(key => key.startsWith('keep-review-drafts:')) ?? ''

const signalled = (s: PanelScene) =>
  s.subscription('refetch-signals', PullRequestDetailPanelMessage.SignalledRefetch({ reason: 'invalidated', pullRequest: target }))

const detailTimer = `pull-request-detail-timer:${JSON.stringify(pullRequestTargetKey(target))}`
const settleDetailTimer = (s: PanelScene, page: PullRequestDetailPage) =>
  s
    .subscription(detailTimer, PullRequestDetailPanelMessage.TickedDetailTimer())
    .resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page }))

const settlePushRead = (s: PanelScene) =>
  settleActivityRead(settleDetailReads(s, { detail: makeFoundDetailPage(pushedDetail) }), pushedActivity).resolve(
    ReadPullRequestFiles,
    filesReadAt(pushedHead, [pushedFile]),
  )

const loadNewCommits = (s: PanelScene, pressed: Locator.Locator, file: PullRequestFile = pushedFile) => {
  s.click(pressed)
    .expectExact(RefreshPullRequest.make({ pullRequest: target }))
    .resolve(RefreshPullRequest, PullRequestDetailPanelMessage.SucceededRefreshPullRequest())
  return settleFilesRead(settleActivityRead(settleDetailReads(s, { detail: makeFoundDetailPage(pushedDetail) }), pushedActivity), [file], pushedHead)
}

const addedLine = { path: 'src/queue.ts', start: null, end: { side: 'new', line: 2 } } as const
const addedLineQuote = quotedLinesAt(parseUnifiedPatch(makePullRequestFile().patch ?? ''), addedLine) ?? ''
const keptOnAddedLine: ReviewDrafts = { ...noReviewDrafts, comments: [{ anchor: addedLine, quote: addedLineQuote, body: 'Why open?' }] }

const threadPageRead = (cursor: string, ids: ReadonlyArray<string>, nextCommentsCursor: string | null) =>
  reviewing(
    ReviewMessage.SucceededReadThreadComments({
      threadId: 'thread-1',
      cursor,
      output: { _tag: 'Found', page: { comments: ids.map(id => makePullRequestComment({ id })), nextCommentsCursor } },
    }),
  )

const fileCommentCount = Locator.attr('data-diff-comments')

const threadPageAt = (cursor: string) => ReadReviewThreadComments.make({ pullRequest: target, threadId: 'thread-1', cursor })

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

  it.effect('says which verdicts were given before the latest commits, and draws them apart', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(
        makePullRequestActivity({
          reviews: [
            makeSubmittedReview({ id: 'current', commitSha: seenHead }),
            makeSubmittedReview({ id: 'older', state: 'changes-requested', commitSha: pushedHead }),
            makeSubmittedReview({ id: 'gone', commitSha: null }),
            makeSubmittedReview({ id: 'comment', state: 'commented', commitSha: pushedHead }),
            makeSubmittedReview({ id: 'dismissed', state: 'dismissed', commitSha: pushedHead }),
          ],
        }),
      )

      expect(verdictsOf(s)).toEqual([
        ['grace approved these changes', 'current'],
        ['grace requested changes, before the latest commits', 'before-latest-commits'],
        ['grace approved these changes, before the latest commits', 'before-latest-commits'],
        ['grace reviewed', undefined],
        ['grace left a review that was dismissed', undefined],
      ])
      s.expect(inRemark('older', Locator.text('requested changes, before the latest commits'))).toExist()
    }),
  )

  it.effect('marks a verdict of the conversation on screen as older once any answer names a newer commit', () =>
    Effect.gen(function* () {
      const approved = makePullRequestActivity({ reviews: [makeSubmittedReview({ commitSha: seenHead })] })
      const s = yield* conversationScene(approved)
      const before = [['grace approved these changes, before the latest commits', 'before-latest-commits']]
      expect(verdictsOf(s)).toEqual([['grace approved these changes', 'current']])

      settleDetailTimer(s, makeFoundDetailPage(pushedDetail, PAGE_RECEIVED_AT + 1000))
      expect(verdictsOf(s)).toEqual(before)

      settleActivityRead(s, approved)
      expect(verdictsOf(s)).toEqual(before)
    }),
  )

  it.effect('knows the newer commit a conversation names before the pull request itself is read again', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity({ headSha: pushedHead, reviews: [makeSubmittedReview({ commitSha: pushedHead })] }))
      expect(verdictsOf(s)).toEqual([['grace approved these changes', 'current']])
    }),
  )

  it.effect('claims nothing of a verdict while the head commit is unknown', () =>
    Effect.gen(function* () {
      const s = yield* panelSceneOf({ ...detail, headSha: '' })
      settleDraftsRestored(
        settleActivityRead(s.click(button('Conversation')), makePullRequestActivity({ headSha: '', reviews: [makeSubmittedReview({ commitSha: seenHead })] })),
      )
      expect(verdictsOf(s)).toEqual([['grace approved these changes', 'unknown-head']])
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

  it.effect('says what was sent without an answer may be on the forge, and sends it again only once the person says it is not', () =>
    Effect.gen(function* () {
      const write = { _tag: 'Comment', body: 'Nice queue.' } as const
      const unanswered: ReviewDrafts = { comments: [], texts: [{ field: { _tag: 'Comment' }, text: 'Nice queue.' }], unanswered: [write] }
      const box = textbox('Comment on the pull request')
      const notice = Locator.attr('data-pr-maybe-sent', 'comment')
      const s = settleDraftsRestored(settleActivityRead((yield* panelScene()).click(button('Conversation'))), unanswered)
      s.expect(notice)
        .toHaveText(/it may already be on the forge/u)
        .expect(HtmlLocator.role('link', { name: 'Open on the forge' }))
        .toHaveAttribute('href', detail.url)
        .expect(box)
        .toHaveValue('Nice queue.')
        .submit(Locator.attr('data-pr-review-form', 'Comment'))
        .expectNone()
        .click(button('It is not there'))
        .expect(notice)
        .toBeAbsent()
        .submit(Locator.attr('data-pr-review-form', 'Comment'))
        .expectExact(written(write))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.FailedWriteReview({ write, message: 'The connection closed' })))
        .expect(notice)
        .toExist()
        .click(button('It is there'))
      settleConversationAgain(s, makePullRequestActivity()).expect(notice).toBeAbsent().expect(box).toHaveValue('')
    }),
  )

  it.effect('says a reply waits in a review the person has not submitted on the forge, and keeps no draft of it', () =>
    Effect.gen(function* () {
      const activity = makePullRequestActivity({ threads: [makeReviewThread()] })
      const s = yield* conversationScene(activity)
      const reply = { _tag: 'Reply', threadId: 'thread-1', body: 'Because.' } as const
      s.click(button('Reply'))
        .resolve(...focused)
        .type(textbox('Reply to the thread on src/queue.ts, line 2'), 'Because.')
        .submit(Locator.attr('data-pr-review-form', 'Reply'))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.SucceededWriteReview({ write: reply, output: { _tag: 'HeldInPendingReview' } })))
      settleConversationAgain(s, activity)
        .expect(Locator.attr('data-pr-held-reply', 'thread-1'))
        .toHaveText(/waits in a review you have not submitted/u)
        .expect(textbox('Reply to the thread on src/queue.ts, line 2'))
        .toBeAbsent()
      expect(keepDrafts(s)).not.toContain('Because.')
    }),
  )

  it.effect('says when the browser refuses to store the drafts, and when unreadable ones were set aside', () =>
    Effect.gen(function* () {
      const s = settleActivityRead((yield* panelScene()).click(button('Conversation')))
      s.resolve(RestoreReviewDrafts, reviewing(ReviewMessage.RestoredDrafts({ drafts: noReviewDrafts, setAsideAs: 'drafts:unreadable:1' })))
        .expect(Locator.attr('data-pr-drafts-set-aside'))
        .toHaveText(/drafts:unreadable:1/u)
        .expect(Locator.attr('data-pr-drafts-not-kept'))
        .toBeAbsent()
        .type(textbox('Comment on the pull request'), 'Nice')
        .subscription(keepDrafts(s), reviewing(ReviewMessage.FailedKeepDrafts()))
        .expect(Locator.attr('data-pr-drafts-not-kept'))
        .toHaveText(/refused to store your drafts/u)
    }),
  )

  it.effect('shows at once what another panel on the pull request wrote', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity())
      const theirs: ReviewDrafts = { ...noReviewDrafts, texts: [{ field: { _tag: 'Comment' }, text: 'From the other panel' }] }
      s.subscription(
        `review-drafts-changes:${JSON.stringify(pullRequestTargetKey(target))}`,
        reviewing(ReviewMessage.ChangedKeptDrafts({ change: { before: noReviewDrafts, after: theirs } })),
      )
        .expect(textbox('Comment on the pull request'))
        .toHaveValue('From the other panel')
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

  it.effect('reads the conversation again once the timer finds the pull request changed, without losing what is being written', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity())
      const box = textbox('Comment on the pull request')
      settleDetailTimer(s.type(box, 'Nice'), makeFoundDetailPage(detail)).expectNone()
      const changed = { ...detail, updatedAt: DateTime.add(detail.updatedAt, { minutes: 1 }) }
      settleDetailTimer(s, makeFoundDetailPage(changed)).expectExact(ReadPullRequestActivity.make({ pullRequest: target }))
      settleActivityRead(s, makePullRequestActivity({ comments: [makePullRequestComment()] }))
        .expect(Locator.attr('data-pr-remark', 'comment-1'))
        .toExist()
        .expect(box)
        .toHaveValue('Nice')
    }),
  )

  it.effect('keeps a long thread open as far as it was read when the conversation is read again', () =>
    Effect.gen(function* () {
      const long = makeReviewThread({ nextCommentsCursor: 'c1' })
      const s = yield* conversationScene(makePullRequestActivity({ threads: [long] }))
      const shown = () => s.all(inThread('thread-1', Locator.attr('data-pr-remark'))).map(node => node.attrs?.['data-pr-remark'])
      s.click(button('Load more comments')).resolve(ReadReviewThreadComments, threadPageRead('c1', ['second', 'third'], 'c2'))
      s.click(button('Load more comments')).resolve(ReadReviewThreadComments, threadPageRead('c2', ['fourth'], null))
      expect(shown()).toEqual(['thread-comment-1', 'second', 'third', 'fourth'])

      settleConversationAgain(signalled(s), makePullRequestActivity({ threads: [long] }))
      expect(shown()).toEqual(['thread-comment-1', 'second', 'third', 'fourth'])
      s.expectExact(threadPageAt('c1'))
        .resolve(ReadReviewThreadComments, threadPageRead('c1', ['third', 'fourth'], 'c3'))
        .expectExact(threadPageAt('c3'))
        .resolve(ReadReviewThreadComments, threadPageRead('c3', ['fifth'], null))
        .expectNone()
      expect(shown()).toEqual(['thread-comment-1', 'third', 'fourth', 'fifth'])
    }),
  )

  it.effect('shows the reply written to a thread that is gone, for as long as it is not discarded', () =>
    Effect.gen(function* () {
      const s = yield* panelScene()
      const drafts: ReviewDrafts = { comments: [], texts: [{ field: { _tag: 'Reply', threadId: 'gone' }, text: 'So that it drains.' }], unanswered: [] }
      const lost = Locator.attr('data-pr-lost-reply', 'gone')
      settleDraftsRestored(settleActivityRead(s.click(button('Conversation')), makePullRequestActivity({ threads: [makeReviewThread()] })), drafts)
        .expect(lost)
        .toHaveText(/So that it drains\./u)
        .click(Locator.inside(lost, button('Discard')))
        .expect(lost)
        .toBeAbsent()
    }),
  )

  it.effect('loads the rest of a long thread', () =>
    Effect.gen(function* () {
      const s = yield* conversationScene(makePullRequestActivity({ threads: [makeReviewThread({ nextCommentsCursor: 'c1' })] }))
      const page = { comments: [makePullRequestComment({ id: 'later', body: 'It drains hourly.' })], nextCommentsCursor: null }
      s.click(button('Load more comments'))
        .expectExact(ReadReviewThreadComments.make({ pullRequest: target, threadId: 'thread-1', cursor: 'c1' }))
        .resolve(
          ReadReviewThreadComments,
          reviewing(ReviewMessage.SucceededReadThreadComments({ threadId: 'thread-1', cursor: 'c1', output: { _tag: 'Found', page } })),
        )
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
        unread: false,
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

  it.effect('says when the prompt leaves later comments of the thread out', () =>
    Effect.gen(function* () {
      const thread = makeReviewThread({ nextCommentsCursor: 'c1' })
      const s = yield* conversationScene(makePullRequestActivity({ threads: [thread] }), [queueMerges])
      const quoted = { url: thread.comments[0]?.url ?? null, place: 'src/queue.ts, line 2', diffHunk: thread.diffHunk, comments: thread.comments }
      s.click(button('Fix in thread'))
        .emitted(
          IslandEvents.RunCommand({ command: 'thread.open', input: { threadId: 't1', title: 'Queue merges' } }),
          IslandEvents.RunCommand({ command: 'composer.type', input: { text: fixFindingPrompt(detail, { ...quoted, unread: true }) } }),
        )
        .expect(inThread('thread-1', HtmlLocator.role('status')))
        .toHaveText(/later comments/u)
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
        .toHaveText('2 comments')
    }),
  )

  it.effect('counts every comment of a file beside its name, the ones not sent yet included', () =>
    Effect.gen(function* () {
      const threads = [
        makeReviewThread({ comments: ['one', 'two'].map(id => makePullRequestComment({ id })) }),
        makeReviewThread({ id: 'thread-2', line: 1 }),
        makeReviewThread({ id: 'elsewhere', path: 'src/other.ts' }),
      ]
      const s = yield* filesScene({ activity: makePullRequestActivity({ threads }), drafts: keptOnAddedLine })
      s.expect(fileCommentCount).toHaveText('4 comments')

      const single = yield* filesScene({ drafts: keptOnAddedLine })
      single.expect(fileCommentCount).toHaveText('1 comment')
    }),
  )

  it.effect('says a file has more comments than counted until the rest of its threads is read', () =>
    Effect.gen(function* () {
      const activity = makePullRequestActivity({ threads: [makeReviewThread({ nextCommentsCursor: 'c1' })] })
      const s = yield* filesScene({ activity })
      s.expect(fileCommentCount).toHaveText('1+ comments')
      s.click(button('Load more comments')).resolve(ReadReviewThreadComments, threadPageRead('c1', ['second', 'third'], 'c2'))
      s.expect(fileCommentCount).toHaveText('3+ comments')
      s.click(button('Load more comments')).resolve(ReadReviewThreadComments, threadPageRead('c2', ['fourth'], null))
      s.expect(fileCommentCount).toHaveText('4 comments')

      const cut = yield* filesScene({ activity: makePullRequestActivity({ threads: [makeReviewThread()], threadsTruncated: true }) })
      cut.expect(fileCommentCount).toHaveText('1+ comments')

      const commentsCut = yield* filesScene({
        activity: makePullRequestActivity({ threads: [makeReviewThread()], truncated: true, threadsTruncated: false }),
      })
      commentsCut.expect(fileCommentCount).toHaveText('1 comment')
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

      loadNewCommits(s, inSubmitDialog('button', 'Load new commits'))
        .expect(Locator.inside(Locator.attr('data-pr-submit-review'), Locator.attr('data-pr-kept-comment')))
        .toHaveAttribute('data-pr-kept-comment', 'changed')
        .submit(submitForm)
        .expectExact(written({ ...write, expectedHeadSha: pushedHead }))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.FailedWriteReview({ write, message: 'NOTREcode is not reachable' })))
    }),
  )

  it.effect('keeps the review on the diff on screen when everything is read again after a push, until Load new commits is pressed', () =>
    Effect.gen(function* () {
      const s = yield* filesScene({ drafts: keptOnAddedLine })
      s.click(button('Submit review')).expect(newCommitsNotice).toBeAbsent()
      settlePushRead(signalled(s))
        .expect(Locator.attr('data-diff-line', 'added'))
        .toHaveText(/open = true$/u)
        .expect(Locator.inside(Locator.attr('data-pr-submit-review'), newCommitsNotice))
        .toHaveText(/New commits were pushed/u)
        .change(Locator.attr('value', 'approve'), { checked: true })
      const write = { ...approval, comments: [{ anchor: addedLine, body: 'Why open?' }] }
      s.submit(submitForm)
        .expectExact(written(write))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'HeadMoved', headSha: pushedHead } })))
      settlePushRead(signalled(s))
        .expect(Locator.attr('data-diff-line', 'added'))
        .toHaveText(/open = true$/u)

      loadNewCommits(s, inSubmitDialog('button', 'Load new commits'))
        .expect(Locator.attr('data-diff-line', 'added'))
        .toHaveText(/open = null$/u)
        .expect(newCommitsNotice)
        .toBeAbsent()
        .expect(Locator.inside(Locator.attr('data-pr-submit-review'), Locator.attr('data-pr-kept-comment')))
        .toHaveAttribute('data-pr-kept-comment', 'changed')
        .submit(submitForm)
        .expectExact(written({ ...write, expectedHeadSha: pushedHead }))
        .resolve(WritePullRequestReview, accepted(write))
      settleFilesRead(settleActivityRead(settleDetailReads(s, { detail: makeFoundDetailPage(pushedDetail) }), pushedActivity), [pushedFile], pushedHead)
    }),
  )

  it.effect('never aims the review at a commit newer than the diff on screen, whatever the reads in between answered', () =>
    Effect.gen(function* () {
      const s = yield* filesScene()
      settleDetailTimer(s, makeDetailOutcomePage({ _tag: 'ForgeRequestFailed', host: target.host, forgeName: 'GitHub', message: 'answered 502' }))
      settleActivityRead(settleDetailTimer(s, makeFoundDetailPage(pushedDetail)), pushedActivity)
        .expect(newCommitsNotice)
        .toExist()
        .click(button('Submit review'))
        .change(Locator.attr('value', 'approve'), { checked: true })
        .submit(submitForm)
        .expectExact(written(approval))
        .resolve(WritePullRequestReview, reviewing(ReviewMessage.SucceededWriteReview({ write: approval, output: { _tag: 'HeadMoved', headSha: pushedHead } })))
    }),
  )

  it.effect('keeps the diff and its commit when the diff cannot be read again', () =>
    Effect.gen(function* () {
      const s = yield* filesScene()
      settleActivityRead(settleDetailReads(signalled(s), { detail: makeFoundDetailPage(detail) }))
        .resolve(
          ReadPullRequestFiles,
          PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({
            output: { _tag: 'ForgeRequestFailed', host: target.host, forgeName: 'GitHub', message: 'answered 502' },
          }),
        )
        .expect(HtmlLocator.role('alert'))
        .toHaveText('The changed files could not be read again: GitHub could not be read: answered 502')
        .expect(Locator.attr('data-diff-line', 'added'))
        .toHaveText(/open = true$/u)
        .click(button('Submit review'))
        .change(Locator.attr('value', 'approve'), { checked: true })
        .submit(submitForm)
        .expectExact(written(approval))
        .resolve(WritePullRequestReview, accepted(approval))
      settleFilesRead(settleConversationAgain(s, makePullRequestActivity()))
    }),
  )

  it.effect('marks a comment whose range or neighbouring lines changed, though its last line reads the same', () =>
    Effect.gen(function* () {
      const before = '@@ -1,2 +1,4 @@\n const size = 1\n+if (open) {\n+  drain()\n+}'
      const s = yield* filesScene({ files: [makePullRequestFile({ patch: before })] })
      s.click(button('Comment on line 4'))
        .resolve(...focused)
        .type(textbox('Comment on line 4'), 'Why?')
        .click(button('Add to review'))
      s.expect(Locator.attr('data-pr-kept-comment')).toHaveAttribute('data-pr-kept-comment', 'placed')
      settleActivityRead(settleDetailTimer(s, makeFoundDetailPage(pushedDetail)), pushedActivity)
      loadNewCommits(s, button('Load new commits'), makePullRequestFile({ patch: before.replace('drain()', 'drop()') }))
        .expect(Locator.attr('data-pr-kept-comment'))
        .toHaveAttribute('data-pr-kept-comment', 'changed')
    }),
  )

  it.effect('sends no review while a kept comment has a change not taken in, and leads to it', () =>
    Effect.gen(function* () {
      const s = yield* filesScene({ drafts: keptOnAddedLine })
      const submit = inSubmitDialog('button', 'Submit review')
      const box = textbox('Comment on line 2')
      s.click(button('Edit')).resolve(...focused)
      s.click(button('Submit review')).expect(submit).toBeDisabled(false)
      s.click(inSubmitDialog('button', 'Cancel')).type(box, 'Why open by default?').click(button('Collapse all')).click(button('Submit review'))
      s.expect(submit)
        .toBeDisabled()
        .expect(Locator.attr('data-pr-submit-blocked'))
        .toHaveText(/^You changed your comment on src\/queue\.ts, line 2/u)
        .submit(submitForm)
        .expectNone()
        .click(inSubmitDialog('button', 'Go to the comment'))
        .resolve(...focused)
        .expect(Locator.attr('data-pr-submit-review'))
        .toBeAbsent()
        .expect(box)
        .toHaveValue('Why open by default?')
        .click(button('Update comment'))
        .click(button('Submit review'))
        .expect(submit)
        .toBeDisabled(false)
    }),
  )

  it.effect('says beside Submit review what keeps it from being sent', () =>
    Effect.gen(function* () {
      const s = yield* filesScene()
      const blocked = Locator.attr('data-pr-submit-blocked')
      s.click(button('Submit review'))
        .expect(blocked)
        .toHaveText(/^Write a summary, or comment on a line/u)
        .change(Locator.attr('value', 'request-changes'), { checked: true })
        .expect(blocked)
        .toHaveText(/^Write a summary that says what must change/u)
        .change(Locator.attr('value', 'approve'), { checked: true })
        .expect(blocked)
        .toBeAbsent()

      const unread = yield* panelScene()
      settleDraftsRestored(settleActivityRead(unread.click(button(/^Files changed/u))))
        .click(button('Submit review'))
        .change(Locator.attr('value', 'approve'), { checked: true })
        .expect(blocked)
        .toHaveText(/^The diff is still being read/u)
        .resolve(
          ReadPullRequestFiles,
          PullRequestDetailPanelMessage.FailedReadPullRequestFiles({ failure: new PullRequestFilesUnreadable({ message: 'NOTREcode is not reachable' }) }),
        )
        .expect(blocked)
        .toHaveText(/^The diff could not be read/u)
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
