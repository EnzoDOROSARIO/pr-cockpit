import { Component } from '@effect/ui'
import { HtmlCommand } from '@effect/ui/html'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Dialog, DialogEvents } from '@effect/ui-kit'
import { describe, expect, it } from '@effect/vitest'
import { DateTime, Effect, Schema } from 'effect'
import type { PullRequestFilesOutput } from '../../contracts/pull-request-files-contract.ts'
import { quotedLinesAt } from '../../domain/diff-placement.ts'
import { ForgeHost } from '../../domain/forge-repository.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { parseUnifiedPatch } from '../../domain/unified-patch.ts'
import {
  makePullRequestActivity,
  makePullRequestComment,
  makePullRequestDetail,
  makePullRequestFile,
  makePullRequestTarget,
  makeReviewThread,
} from '../../testing/pull-request-fixtures.ts'
import { PullRequestFilesUnreadable } from '../queries/get-pull-request-files.ts'
import { ReadPullRequestViewedFiles } from '../pull-request-viewed-files/viewed-files-commands.ts'
import { ViewedFilesMessage } from '../pull-request-viewed-files/viewed-files-message.ts'
import { makeFoundDetailPage, settleActivityRead, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { DIFF_OPTIONS_MENU_ID } from './diff-options-menu.ts'
import { KeepDiffSettings } from './diff-settings-commands.ts'
import type { DiffSettings } from './diff-settings-storage.ts'
import { MoveFocusWithArrows } from '../pull-requests/move-focus-with-arrows.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import type { ReviewDrafts } from '../pull-request-review/pull-request-review-message.ts'
import {
  HighlightPullRequestFiles,
  PullRequestDetailPanel,
  ReadPullRequestActivity,
  ReadPullRequestFiles,
  ReadPullRequestPanelParams,
  ReadReviewThreadComments,
  WritePullRequestReview,
} from './pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { highlightToneSources, toneSourcesOf } from './pull-request-file-tones.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'

const target = makePullRequestTarget(7)
const detail = makePullRequestDetail({ number: 7, changeSize: { additions: 120, deletions: 8, changedFiles: 5 } })

const foundFiles = (files: ReadonlyArray<PullRequestFile>, truncated = false): PullRequestFilesOutput => ({
  _tag: 'Found',
  files: { headSha: detail.headSha, files, truncated },
  fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
})

interface SceneReads {
  readonly activity?: ReturnType<typeof makePullRequestActivity> | undefined
  readonly drafts?: ReviewDrafts | undefined
}

const summarySceneWith = (diffSettings?: DiffSettings, reads: SceneReads = {}) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(
      ReadPullRequestPanelParams,
      PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({
        params: writePullRequestPanelParams(target),
        ...(diffSettings === undefined ? null : { diffSettings }),
      }),
    )
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail), ...reads })
  })

const summaryScene = summarySceneWith()

const filesButton = HtmlLocator.role('button', { name: 'Files changed (5)' })

type Scene = Effect.Success<typeof summaryScene>

const ReadArgs = Schema.Struct({ pullRequest: PullRequestTarget, readSeq: Schema.Int, afterWrite: Schema.Int })

const settleViewedRead = (s: Scene) => {
  const entry = s.current.pending.find(each => each.command.name === 'pr-cockpit/ReadPullRequestViewedFiles')
  if (entry === undefined) {
    throw new Error('expected a pending viewed-files read')
  }
  const args = Schema.decodeUnknownSync(ReadArgs)(entry.command.args)
  return s.resolve(
    ReadPullRequestViewedFiles.make(args),
    PullRequestDetailPanelMessage.GotViewedFilesMessage({
      message: ViewedFilesMessage.LoadedViewedFiles({
        pullRequest: args.pullRequest,
        readSeq: args.readSeq,
        afterWrite: args.afterWrite,
        output: {
          _tag: 'Found',
          viewedFiles: { headSha: detail.headSha, states: {}, truncated: false },
          fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
        },
      }),
    }),
  )
}

/** What the page's highlighter (its test stand-in) answers for `files`. */
const tonedFiles = (files: ReadonlyArray<PullRequestFile>) =>
  Effect.map(highlightToneSources(toneSourcesOf(files)), tones => PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones }))

const openedFilesSceneWith = (diffSettings?: DiffSettings, reads: SceneReads = {}) =>
  Effect.map(summarySceneWith(diffSettings, reads), s => settleViewedRead(settleActivityRead(s.click(filesButton), reads.activity)))

const filesSceneWith = (diffSettings: DiffSettings | undefined, files: ReadonlyArray<PullRequestFile>, truncated = false, reads: SceneReads = {}) =>
  Effect.gen(function* () {
    const s = yield* openedFilesSceneWith(diffSettings, reads)
    const read = s.resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: foundFiles(files, truncated) }))
    return toneSourcesOf(files).length === 0 ? read : read.resolve(HighlightPullRequestFiles, yield* tonedFiles(files))
  })

const filesScene = (files: ReadonlyArray<PullRequestFile>, truncated = false) => filesSceneWith(undefined, files, truncated)

const openedFilesScene = openedFilesSceneWith()

const inFile = (path: string, locator: Locator.Locator) => Locator.inside(Locator.attr('data-diff-file', path), locator)
const openDiffOptionsMenu = (s: Scene) =>
  s.childEmit(Dialog, DIFF_OPTIONS_MENU_ID, DialogEvents.RequestedOpen({ triggerId: null })).expectMount(MoveFocusWithArrows({}))
const closeDiffOptionsMenu = (s: Scene) => s.childEmit(Dialog, DIFF_OPTIONS_MENU_ID, DialogEvents.RequestedClose({ reason: 'escape-key' }))
const hideTestFilesBox = () =>
  Locator.inside(Locator.attr('data-pr-diff-options-menu'), HtmlLocator.role('checkbox', { name: 'Hide test files', hidden: true }))
const expandedOf = (path: string) => inFile(path, Locator.attr('aria-expanded'))
const focused = [HtmlCommand.Focus, { found: true }] as const

describe('Pull request panel: files changed', () => {
  it.effect('reads the diffs only once Files changed is pressed, and shows them in place of the summary', () =>
    Effect.gen(function* () {
      const s = yield* summaryScene
      s.expect(HtmlLocator.role('heading', { name: 'Description' })).toExist()

      s.click(filesButton).expectExact(
        ReadPullRequestActivity.make({ pullRequest: target }),
        ReadPullRequestFiles.make({ pullRequest: target }),
        ReadPullRequestViewedFiles.make({ pullRequest: target, readSeq: 1, afterWrite: 0 }),
      )
      settleActivityRead(s)
        .expect(HtmlLocator.role('status', { name: 'Loading the changed files' }))
        .toExist()
        .expect(HtmlLocator.role('heading', { name: 'Description' }))
        .toBeAbsent()
        .resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: foundFiles([makePullRequestFile()]) }))
        .resolve(HighlightPullRequestFiles, yield* tonedFiles([makePullRequestFile()]))
      settleViewedRead(s)

      expect(s.all(inFile('src/queue.ts', Locator.attr('data-diff-line'))).map(node => [node.attrs?.['data-diff-line'], Locator.textOf(node)])).toEqual([
        ['context', '11const size = 1'],
        ['removed', '2−const open = false'],
        ['added', '2+const open = true'],
      ])
      s.expect(inFile('src/queue.ts', Locator.attr('data-diff-hunk'))).toHaveText('@@ -1,2 +1,2 @@ export const queue')

      s.click(HtmlLocator.role('button', { name: 'Summary' }))
        .expect(HtmlLocator.role('heading', { name: 'Description' }))
        .toExist()
    }),
  )

  it.effect('folds and opens one file or all of them, a large one folded at first', () =>
    Effect.gen(function* () {
      const s = yield* filesScene([makePullRequestFile(), makePullRequestFile({ path: 'pnpm-lock.yaml', additions: 5000 })])
      const patches = () => s.all(Locator.attr('data-diff-patch')).length
      const lockfile = inFile('pnpm-lock.yaml', Locator.attr('aria-expanded'))

      s.expect(lockfile).toHaveAttribute('aria-expanded', 'false')
      expect(patches()).toBe(1)
      s.click(lockfile).expect(lockfile).toHaveAttribute('aria-expanded', 'true')
      expect(patches()).toBe(2)
      s.click(HtmlLocator.role('button', { name: 'Collapse all' }))
      expect(patches()).toBe(0)
      s.click(HtmlLocator.role('button', { name: 'Expand all' }))
      expect(patches()).toBe(2)
    }),
  )

  it.effect('colours each diff line with the page’s highlighter, a removed line in its old side’s grammar', () =>
    Effect.gen(function* () {
      const notes = makePullRequestFile({ path: 'NOTES', patch: '@@ -1 +1 @@\n-const a = 1\n+const a = 2' })
      const s = yield* filesScene([makePullRequestFile(), notes])
      const tones = (path: string) => s.all(inFile(path, Locator.attr('data-tone'))).map(node => [node.attrs?.['data-tone'], Locator.textOf(node)])

      expect(tones('src/queue.ts')).toEqual([
        ['keyword', 'const'],
        ['constant', '1'],
        ['keyword', 'const'],
        ['constant', 'false'],
        ['keyword', 'const'],
        ['constant', 'true'],
      ])
      expect(s.all(inFile('src/queue.ts', Locator.attr('data-tone', 'keyword'))).map(node => node.attrs?.['class'])).toEqual(
        Array.from({ length: 3 }, () => 'tone-keyword'),
      )
      expect(s.all(inFile('src/queue.ts', Locator.attr('data-diff-line'))).map(Locator.textOf)).toEqual([
        '11const size = 1',
        '2−const open = false',
        '2+const open = true',
      ])
      // A file the highlighter has no grammar for stays plain.
      expect(tones('NOTES')).toEqual([])
    }),
  )

  it.effect('draws a line plain once its colours no longer spell it, until the new diff is coloured', () =>
    Effect.gen(function* () {
      const s = yield* filesScene([makePullRequestFile()])
      const pushed = makePullRequestFile({ patch: '@@ -1,2 +1,2 @@ export const queue\n const size = 1\n-const open = false\n+let open = null' })
      const added = inFile('src/queue.ts', Locator.attr('data-diff-line', 'added'))

      settleActivityRead(s.click(HtmlLocator.role('button', { name: 'Summary' })).click(filesButton)).resolve(
        ReadPullRequestFiles,
        PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: foundFiles([pushed]) }),
      )
      settleViewedRead(s)
      expect(s.all(Locator.inside(added, Locator.attr('data-tone')))).toEqual([])
      s.expect(added).toHaveText('2+let open = null')

      s.resolve(HighlightPullRequestFiles, yield* tonedFiles([pushed]))
      expect(s.all(Locator.inside(added, Locator.attr('data-tone'))).map(Locator.textOf)).toEqual(['let', 'null'])
    }),
  )

  it.effect('names a moved file’s old path and says why a file shows no lines, and when files are left out', () =>
    Effect.gen(function* () {
      const none = { patch: null, additions: 0, deletions: 0 }
      const s = yield* filesScene(
        [
          makePullRequestFile({ ...none, path: 'new.ts', previousPath: 'old.ts', status: 'renamed' }),
          makePullRequestFile({ ...none, path: 'archive.zip', status: 'added' }),
          makePullRequestFile({ ...none, path: 'schema.json', additions: 300 }),
        ],
        true,
      )

      s.expect(inFile('new.ts', Locator.attr('aria-expanded')))
        .toHaveText('old.ts → new.tsrenamed+0−0')
        .expect(inFile('new.ts', Locator.attr('data-diff-status')))
        .toHaveText('renamed')
        .expect(inFile('new.ts', Locator.attr('data-diff-missing')))
        .toHaveText('Moved without changes.')
        .expect(inFile('archive.zip', Locator.attr('data-diff-missing')))
        .toHaveAttribute('data-diff-missing', 'no-text')
        .expect(inFile('schema.json', Locator.attr('data-diff-missing')))
        .toHaveAttribute('data-diff-missing', 'too-large')
        .expect(Locator.attr('data-pr-files-listed'))
        .toHaveText('The first 3 files. Open the pull request on its forge to see the rest.')
    }),
  )

  it.effect('reads the diffs again each time it is opened, keeping the last ones when that fails', () =>
    Effect.gen(function* () {
      const s = yield* filesScene([makePullRequestFile()])

      settleActivityRead(s.click(HtmlLocator.role('button', { name: 'Summary' })).click(filesButton))
        .expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toExist()
        .resolve(
          ReadPullRequestFiles,
          PullRequestDetailPanelMessage.FailedReadPullRequestFiles({ failure: new PullRequestFilesUnreadable({ message: 'NOTREcode is not reachable' }) }),
        )
        .expect(HtmlLocator.role('alert'))
        .toHaveText('The changed files could not be read again: NOTREcode is not reachable')
        .expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toExist()
      settleViewedRead(s)
    }),
  )

  it.effect('says when the diffs could not be read at all', () =>
    Effect.gen(function* () {
      const s = yield* openedFilesScene
      s.resolve(
        ReadPullRequestFiles,
        PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({
          output: { _tag: 'ForgeRequestFailed', host: ForgeHost.make('github.com'), forgeName: 'GitHub', message: 'answered 502' },
        }),
      )
        .expect(HtmlLocator.role('alert'))
        .toHaveText('The changed files could not be read: GitHub could not be read: answered 502')
    }),
  )

  it.effect('offers Diff options before Collapse all, opens its menu and toggles Wrap long lines', () =>
    Effect.gen(function* () {
      const s = yield* filesScene([makePullRequestFile()])
      const diffButton = HtmlLocator.role('button', { name: 'Diff options' })
      const collapseButton = HtmlLocator.role('button', { name: 'Collapse all' })
      const diffNode = diffButton.all(s.root)[0]
      const collapseNode = collapseButton.all(s.root)[0]
      if (diffNode === undefined || collapseNode === undefined) {
        throw new Error('expected both toolbar buttons')
      }
      expect(Locator.elements(s.root).indexOf(diffNode)).toBeLessThan(Locator.elements(s.root).indexOf(collapseNode))

      const patch = inFile('src/queue.ts', Locator.attr('data-diff-patch'))
      const menu = Locator.attr('data-pr-diff-options-menu')
      const wrapBox = Locator.inside(menu, HtmlLocator.role('checkbox', { name: 'Wrap long lines', hidden: true }))
      s.expect(patch).toHaveAttribute('data-diff-wrap', 'on')
      s.childEmit(Dialog, DIFF_OPTIONS_MENU_ID, DialogEvents.RequestedOpen({ triggerId: null })).expectMount(MoveFocusWithArrows({}))
      s.expect(menu)
        .toExist()
        .expect(wrapBox)
        .toBeChecked()
        .expect(HtmlLocator.role('checkbox', { name: 'Hide test files', hidden: true }))
        .toBeAbsent()

      s.click(wrapBox).expect(patch).toHaveAttribute('data-diff-wrap', 'off')
      expect(s.pending.map(entry => [entry.command.name, entry.command.args])).toContainEqual([
        'pr-cockpit/KeepDiffSettings',
        { settings: { wrapLines: false, hideTestFiles: false } },
      ])
      s.resolve(KeepDiffSettings, Component.noop).expect(wrapBox).toBeChecked(false)
      s.click(wrapBox).expect(patch).toHaveAttribute('data-diff-wrap', 'on')
      s.resolve(KeepDiffSettings, Component.noop)

      s.childEmit(Dialog, DIFF_OPTIONS_MENU_ID, DialogEvents.RequestedClose({ reason: 'escape-key' }))
        .expect(menu)
        .toBeAbsent()
    }),
  )

  it.effect('starts with the wrap choice it was opened with', () =>
    Effect.gen(function* () {
      const s = yield* filesSceneWith({ wrapLines: false, hideTestFiles: false }, [makePullRequestFile()])
      s.expect(inFile('src/queue.ts', Locator.attr('data-diff-patch'))).toHaveAttribute('data-diff-wrap', 'off')
    }),
  )
  it.effect('follows every wrap and hiding change from another panel without writing it back', () =>
    Effect.gen(function* () {
      const s = yield* filesScene([makePullRequestFile(), makePullRequestFile({ path: 'src/queue.test.ts' })])
      const received = (settings: DiffSettings) => s.subscription('diff-settings-changes', PullRequestDetailPanelMessage.ReceivedDiffSettings({ settings }))
      received({ wrapLines: false, hideTestFiles: false })
        .expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toHaveAttribute('data-diff-wrap', 'off')
      expect(s.pending.some(entry => entry.command.name === 'pr-cockpit/KeepDiffSettings')).toBe(false)
      received({ wrapLines: false, hideTestFiles: true }).expect(Locator.attr('data-diff-file', 'src/queue.test.ts')).toBeAbsent()
      expect(s.pending.some(entry => entry.command.name === 'pr-cockpit/KeepDiffSettings')).toBe(false)
      received({ wrapLines: true, hideTestFiles: false })
        .expect(Locator.attr('data-diff-file', 'src/queue.test.ts'))
        .toExist()
        .expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toHaveAttribute('data-diff-wrap', 'on')
    }),
  )

  it.effect('hides test files, counts the hidden ones with discussions, keeps counts full and Show turns the setting off', () =>
    Effect.gen(function* () {
      const files = [makePullRequestFile(), makePullRequestFile({ path: 'src/queue.test.ts' }), makePullRequestFile({ path: 'src/__mocks__/queue.ts' })]
      const thread = makeReviewThread({ id: 'thread-test', path: 'src/queue.test.ts' })
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: true }, files, false, {
        activity: makePullRequestActivity({ threads: [thread] }),
      })
      const hidden = Locator.attr('data-pr-test-files-hidden')
      const show = Locator.attr('data-pr-test-files-show')
      s.expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toExist()
        .expect(Locator.attr('data-diff-file', 'src/queue.test.ts'))
        .toBeAbsent()
        .expect(Locator.attr('data-diff-file', 'src/__mocks__/queue.ts'))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-files-listed'))
        .toHaveText('3 files')
        .expect(hidden)
        .toHaveText(', 2 test files hidden, 1 with discussions or comments not sent')
        .expect(Locator.attr('data-pr-files-viewed-total'))
        .toHaveAttribute('data-pr-files-viewed-total', '3')
      s.expect(show).toExist()
      s.click(show)
        .expect(Locator.attr('data-diff-file', 'src/queue.test.ts'))
        .toExist()
        .expect(Locator.attr('data-diff-file', 'src/__mocks__/queue.ts'))
        .toExist()
        .expect(hidden)
        .toBeAbsent()
      expect(s.pending.map(entry => [entry.command.name, entry.command.args])).toContainEqual([
        'pr-cockpit/KeepDiffSettings',
        { settings: { wrapLines: true, hideTestFiles: false } },
      ])
      s.resolve(KeepDiffSettings, Component.noop)
    }),
  )

  it.effect('offers Hide test files only when the diff has a test file or the setting is on', () =>
    Effect.gen(function* () {
      const plain = yield* filesScene([makePullRequestFile()])
      openDiffOptionsMenu(plain)
      expect(hideTestFilesBox().all(plain.root)).toHaveLength(0)

      const plainKept = yield* filesSceneWith({ wrapLines: true, hideTestFiles: true }, [makePullRequestFile()])
      openDiffOptionsMenu(plainKept)
      plainKept.expect(hideTestFilesBox()).toBeChecked()

      const withTest = yield* filesScene([makePullRequestFile(), makePullRequestFile({ path: 'src/queue.test.ts' })])
      openDiffOptionsMenu(withTest)
      withTest.expect(hideTestFilesBox()).toBeChecked(false)
      withTest
        .click(hideTestFilesBox())
        .expect(Locator.attr('data-diff-file', 'src/queue.test.ts'))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-test-files-hidden'))
        .toHaveText(', 1 test file hidden')
      withTest.resolve(KeepDiffSettings, Component.noop)
    }),
  )

  it.effect('keeps a hidden test file out of the off-diff notice and sends its draft as usual', () =>
    Effect.gen(function* () {
      const testFile = makePullRequestFile({ path: 'src/queue.test.ts' })
      const anchor = { path: testFile.path, start: null, end: { side: 'new' as const, line: 2 } }
      const quote = quotedLinesAt(parseUnifiedPatch(testFile.patch ?? ''), anchor) ?? ''
      const drafts: ReviewDrafts = { comments: [{ anchor, quote, body: 'Why open?' }], texts: [], unanswered: [] }
      const files = [makePullRequestFile(), testFile]
      const expectedWrite = {
        _tag: 'SubmitReview',
        verdict: 'comment',
        body: '',
        comments: [{ anchor, body: 'Why open?' }],
        expectedHeadSha: detail.headSha,
      } as const
      const submittedWith = (hideTestFiles: boolean) =>
        Effect.gen(function* () {
          const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles }, files, false, { drafts })
          if (hideTestFiles) {
            s.expect(Locator.attr('data-diff-file', 'src/queue.test.ts'))
              .toBeAbsent()
              .expect(Locator.attr('aria-label', 'Your comments on files no longer in this diff'))
              .toBeAbsent()
              .expect(Locator.attr('data-pr-test-files-hidden'))
              .toHaveText(', 1 test file hidden, 1 with discussions or comments not sent')
            s.expect(Locator.attr('data-pr-review-bar')).toHaveText('1 comment in your review, not sent yet.')
          }
          s.click(HtmlLocator.role('button', { name: 'Submit review (1)' }))
          s.submit(Locator.inside(Locator.attr('data-pr-submit-review'), Locator.tag('form')))
          const args = s.current.pending.find(entry => entry.command.name === 'pr-cockpit/WritePullRequestReview')?.command.args
          expect(args).toEqual({ pullRequest: target, write: expectedWrite })
          s.resolve(
            WritePullRequestReview,
            PullRequestDetailPanelMessage.GotReviewMessage({
              message: ReviewMessage.SucceededWriteReview({ write: expectedWrite, output: { _tag: 'Unconfirmed', message: 'Not confirmed' } }),
            }),
          )
          return args
        })
      expect(yield* submittedWith(true)).toEqual(yield* submittedWith(false))
    }),
  )

  it.effect('keeps a test file whose comment box is open shown while hiding is on', () =>
    Effect.gen(function* () {
      const testFile = makePullRequestFile({ path: 'src/queue.test.ts' })
      const anchor = { path: testFile.path, start: null, end: { side: 'new' as const, line: 2 } }
      const quote = quotedLinesAt(parseUnifiedPatch(testFile.patch ?? ''), anchor) ?? ''
      const field = { _tag: 'Line' as const, anchor, quote }
      const drafts: ReviewDrafts = { comments: [], texts: [{ field, text: 'A comment being typed.' }], unanswered: [] }
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: true }, [makePullRequestFile(), testFile], false, { drafts })
      s.expect(Locator.attr('data-diff-file', 'src/queue.test.ts')).toExist().expect(Locator.attr('data-pr-test-files-hidden')).toBeAbsent()
      s.click(
        Locator.inside(
          Locator.inside(Locator.attr('data-diff-file', 'src/queue.test.ts'), Locator.attr('data-pr-review-form', 'Line')),
          HtmlLocator.role('button', { name: 'Cancel' }),
        ),
      )
        .expect(Locator.attr('data-diff-file', 'src/queue.test.ts'))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-test-files-hidden'))
        .toHaveText(', 1 test file hidden')
    }),
  )

  it.effect('keeps a test file shown while a later comment in its thread is being edited with hiding on', () =>
    Effect.gen(function* () {
      const testFile = makePullRequestFile({ path: 'src/queue.test.ts' })
      const thread = makeReviewThread({
        id: 'thread-test',
        path: testFile.path,
        comments: [makePullRequestComment({ id: 'first' })],
        nextCommentsCursor: 'c1',
      })
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: false }, [makePullRequestFile(), testFile], false, {
        activity: makePullRequestActivity({ threads: [thread] }),
      })
      const later = makePullRequestComment({ id: 'later', body: 'It drains hourly.', viewerCanEdit: true })
      s.click(Locator.inside(Locator.attr('data-pr-thread', 'thread-test'), HtmlLocator.role('button', { name: 'Load more comments' })))
        .expectExact(ReadReviewThreadComments.make({ pullRequest: target, threadId: 'thread-test', cursor: 'c1' }))
        .resolve(
          ReadReviewThreadComments,
          PullRequestDetailPanelMessage.GotReviewMessage({
            message: ReviewMessage.SucceededReadThreadComments({
              threadId: 'thread-test',
              cursor: 'c1',
              output: { _tag: 'Found', page: { comments: [later], nextCommentsCursor: null } },
            }),
          }),
        )
      s.click(Locator.inside(Locator.attr('data-pr-remark', 'later'), HtmlLocator.role('button', { name: 'Edit' }))).resolve(...focused)
      const editBox = Locator.inside(Locator.attr('data-diff-file', testFile.path), HtmlLocator.role('textbox', { name: 'Edit your comment' }))
      s.expect(editBox).toHaveValue('It drains hourly.')
      s.subscription('diff-settings-changes', PullRequestDetailPanelMessage.ReceivedDiffSettings({ settings: { wrapLines: true, hideTestFiles: true } }))
      s.expect(Locator.attr('data-diff-file', testFile.path)).toExist().expect(editBox).toHaveValue('It drains hourly.')
      s.expect(Locator.attr('data-pr-test-files-hidden')).toBeAbsent()
    }),
  )

  it.effect('counts a hidden test file holding an unsent edit of a later thread comment', () =>
    Effect.gen(function* () {
      const testFile = makePullRequestFile({ path: 'src/queue.test.ts' })
      const thread = makeReviewThread({
        id: 'thread-test',
        path: testFile.path,
        comments: [makePullRequestComment({ id: 'first' })],
        nextCommentsCursor: 'c1',
      })
      const drafts: ReviewDrafts = {
        comments: [],
        texts: [],
        unanswered: [{ _tag: 'EditComment', commentId: 'later', place: 'thread', body: 'Edited' }],
      }
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: false }, [makePullRequestFile(), testFile], false, {
        activity: makePullRequestActivity({ threads: [thread] }),
        drafts,
      })
      const later = makePullRequestComment({ id: 'later', body: 'It drains hourly.', viewerCanEdit: true })
      s.click(Locator.inside(Locator.attr('data-pr-thread', 'thread-test'), HtmlLocator.role('button', { name: 'Load more comments' })))
        .expectExact(ReadReviewThreadComments.make({ pullRequest: target, threadId: 'thread-test', cursor: 'c1' }))
        .resolve(
          ReadReviewThreadComments,
          PullRequestDetailPanelMessage.GotReviewMessage({
            message: ReviewMessage.SucceededReadThreadComments({
              threadId: 'thread-test',
              cursor: 'c1',
              output: { _tag: 'Found', page: { comments: [later], nextCommentsCursor: null } },
            }),
          }),
        )
      s.subscription('diff-settings-changes', PullRequestDetailPanelMessage.ReceivedDiffSettings({ settings: { wrapLines: true, hideTestFiles: true } }))
      s.expect(Locator.attr('data-diff-file', testFile.path))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-test-files-hidden'))
        .toHaveText(', 1 test file hidden, 1 with discussions or comments not sent')
    }),
  )

  it.effect('keeps a test file drawn for a kept draft whose lines are gone, and hides it once removed so the review can be sent', () =>
    Effect.gen(function* () {
      const testFile = makePullRequestFile({ path: 'src/queue.test.ts' })
      const liveAnchor = { path: testFile.path, start: null, end: { side: 'new' as const, line: 2 } }
      const quote = quotedLinesAt(parseUnifiedPatch(testFile.patch ?? ''), liveAnchor) ?? ''
      const anchor = { path: testFile.path, start: null, end: { side: 'new' as const, line: 40 } }
      const drafts: ReviewDrafts = {
        comments: [{ anchor, quote, body: 'This old line is gone.' }],
        texts: [],
        unanswered: [],
      }
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: true }, [makePullRequestFile(), testFile], false, { drafts })
      const card = Locator.inside(Locator.attr('data-diff-file', testFile.path), Locator.attr('data-pr-kept-comment', 'missing'))
      const remove = Locator.inside(card, HtmlLocator.role('button', { name: 'Remove' }))
      const submit = Locator.inside(Locator.attr('data-pr-submit-review'), HtmlLocator.role('button', { name: 'Submit review', hidden: true }))
      const cancel = Locator.inside(Locator.attr('data-pr-submit-review'), HtmlLocator.role('button', { name: 'Cancel', hidden: true }))
      s.expect(Locator.attr('data-diff-file', testFile.path)).toExist()
      s.expect(card).toHaveText(/This old line is gone\./u)
      s.expect(remove).toExist()
      s.expect(Locator.attr('data-pr-test-files-hidden')).toBeAbsent()

      s.click(HtmlLocator.role('button', { name: 'Submit review (1)' }))
      s.change(Locator.attr('value', 'approve'), { checked: true })
      s.expect(submit).toBeDisabled()
      s.click(cancel)

      s.click(remove)
        .expect(Locator.attr('data-diff-file', testFile.path))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-test-files-hidden'))
        .toHaveText(', 1 test file hidden')
      const write = {
        _tag: 'SubmitReview',
        verdict: 'approve',
        body: '',
        comments: [],
        expectedHeadSha: detail.headSha,
      } as const
      s.click(HtmlLocator.role('button', { name: 'Submit review' }))
      s.expect(submit).toBeDisabled(false)
      s.click(submit)
        .expectExact(WritePullRequestReview.make({ pullRequest: target, write }))
        .resolve(
          WritePullRequestReview,
          PullRequestDetailPanelMessage.GotReviewMessage({
            message: ReviewMessage.SucceededWriteReview({ write, output: { _tag: 'Unconfirmed', message: 'Not confirmed' } }),
          }),
        )
    }),
  )

  it.effect('reveals the hidden test file a comment asks for, open and reached, keeping the setting on and the other tests hidden', () =>
    Effect.gen(function* () {
      const first = makePullRequestFile({ path: 'src/first.test.ts' })
      const second = makePullRequestFile({ path: 'src/second.test.ts' })
      const anchor = { path: first.path, start: null, end: { side: 'new' as const, line: 2 } }
      const quote = quotedLinesAt(parseUnifiedPatch(first.patch ?? ''), anchor) ?? ''
      const field = { _tag: 'Line' as const, anchor, quote }
      const drafts: ReviewDrafts = {
        comments: [{ anchor, quote, body: 'Why open?' }],
        texts: [{ field, text: 'Why open by default?' }],
        unanswered: [],
      }
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: true }, [makePullRequestFile(), first, second], false, { drafts })
      const focused = [HtmlCommand.Focus, { found: true }] as const
      s.expect(Locator.attr('data-diff-file', first.path)).toExist().expect(Locator.attr('data-diff-file', second.path)).toBeAbsent()
      s.click(HtmlLocator.role('button', { name: 'Submit review (1)' }))
      s.click(Locator.inside(Locator.attr('data-pr-submit-review'), HtmlLocator.role('button', { name: 'Go to the comment', hidden: true })))
        .resolve(...focused)
        .expect(Locator.attr('data-pr-submit-review'))
        .toBeAbsent()
      s.click(
        Locator.inside(
          Locator.inside(Locator.attr('data-diff-file', first.path), Locator.attr('data-pr-review-form', 'Line')),
          HtmlLocator.role('button', { name: 'Cancel' }),
        ),
      )
        .expect(Locator.attr('data-diff-file', first.path))
        .toExist()
        .expect(Locator.attr('data-diff-file', second.path))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-test-files-hidden'))
        .toHaveText(', 1 test file hidden')
    }),
  )

  it.effect('folds only the files drawn, and keeps every fold when hiding changes', () =>
    Effect.gen(function* () {
      const big = makePullRequestFile({ path: 'src/big.ts', additions: 5000 })
      const testFile = makePullRequestFile({ path: 'src/queue.test.ts' })
      const s = yield* filesScene([makePullRequestFile(), big, testFile])
      s.expect(expandedOf('src/queue.ts'))
        .toHaveAttribute('aria-expanded', 'true')
        .expect(expandedOf('src/big.ts'))
        .toHaveAttribute('aria-expanded', 'false')
        .expect(expandedOf('src/queue.test.ts'))
        .toHaveAttribute('aria-expanded', 'true')
      s.click(expandedOf('src/queue.test.ts')).expect(expandedOf('src/queue.test.ts')).toHaveAttribute('aria-expanded', 'false')
      openDiffOptionsMenu(s)
      s.click(hideTestFilesBox()).expect(Locator.attr('data-diff-file', 'src/queue.test.ts')).toBeAbsent()
      s.resolve(KeepDiffSettings, Component.noop)
      closeDiffOptionsMenu(s)
      s.click(HtmlLocator.role('button', { name: 'Collapse all' }))
        .expect(expandedOf('src/queue.ts'))
        .toHaveAttribute('aria-expanded', 'false')
      s.click(HtmlLocator.role('button', { name: 'Expand all' }))
        .expect(expandedOf('src/queue.ts'))
        .toHaveAttribute('aria-expanded', 'true')
        .expect(expandedOf('src/big.ts'))
        .toHaveAttribute('aria-expanded', 'true')
      s.click(Locator.attr('data-pr-test-files-show')).expect(expandedOf('src/queue.test.ts')).toHaveAttribute('aria-expanded', 'false')
      s.resolve(KeepDiffSettings, Component.noop)
    }),
  )

  it.effect('says when every changed file is a test file, with a Show button and never an empty list', () =>
    Effect.gen(function* () {
      const files = [makePullRequestFile({ path: 'src/a.test.ts' }), makePullRequestFile({ path: 'tests/b.spec.ts' })]
      const s = yield* filesSceneWith({ wrapLines: true, hideTestFiles: true }, files)
      s.expect(Locator.attr('data-pr-test-files-all-hidden'))
        .toHaveText('All 2 changed files are test files, hidden.Show')
        .expect(Locator.attr('data-pr-files-empty'))
        .toBeAbsent()
        .expect(Locator.attr('data-pr-files-listed'))
        .toHaveText('2 files')
      s.click(Locator.inside(Locator.attr('data-pr-test-files-all-hidden'), HtmlLocator.role('button', { name: 'Show' })))
        .expect(Locator.attr('data-pr-test-files-all-hidden'))
        .toBeAbsent()
        .expect(Locator.attr('data-diff-file', 'src/a.test.ts'))
        .toExist()
        .expect(Locator.attr('data-diff-file', 'tests/b.spec.ts'))
        .toExist()
      s.resolve(KeepDiffSettings, Component.noop)
    }),
  )
})
