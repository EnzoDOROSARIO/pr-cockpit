import { Component } from '@effect/ui'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Dialog, DialogEvents } from '@effect/ui-kit'
import { describe, expect, it } from '@effect/vitest'
import { DateTime, Effect, Schema } from 'effect'
import type { PullRequestFilesOutput } from '../../contracts/pull-request-files-contract.ts'
import { ForgeHost } from '../../domain/forge-repository.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { makePullRequestDetail, makePullRequestFile, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { PullRequestFilesUnreadable } from '../queries/get-pull-request-files.ts'
import { ReadPullRequestViewedFiles } from '../pull-request-viewed-files/viewed-files-commands.ts'
import { ViewedFilesMessage } from '../pull-request-viewed-files/viewed-files-message.ts'
import { makeFoundDetailPage, settleActivityRead, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { DIFF_OPTIONS_MENU_ID } from './diff-options-menu.ts'
import { KeepDiffSettings } from './diff-settings-commands.ts'
import type { DiffSettings } from './diff-settings-storage.ts'
import { MoveFocusWithArrows } from '../pull-requests/move-focus-with-arrows.ts'
import {
  HighlightPullRequestFiles,
  PullRequestDetailPanel,
  ReadPullRequestActivity,
  ReadPullRequestFiles,
  ReadPullRequestPanelParams,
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

const summarySceneWith = (diffSettings?: DiffSettings) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(
      ReadPullRequestPanelParams,
      PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({
        params: writePullRequestPanelParams(target),
        ...(diffSettings === undefined ? null : { diffSettings }),
      }),
    )
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail) })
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

const openedFilesSceneWith = (diffSettings?: DiffSettings) =>
  Effect.map(summarySceneWith(diffSettings), s => settleViewedRead(settleActivityRead(s.click(filesButton))))

const filesSceneWith = (diffSettings: DiffSettings | undefined, files: ReadonlyArray<PullRequestFile>, truncated = false) =>
  Effect.gen(function* () {
    const s = yield* openedFilesSceneWith(diffSettings)
    const read = s.resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: foundFiles(files, truncated) }))
    return toneSourcesOf(files).length === 0 ? read : read.resolve(HighlightPullRequestFiles, yield* tonedFiles(files))
  })

const filesScene = (files: ReadonlyArray<PullRequestFile>, truncated = false) => filesSceneWith(undefined, files, truncated)

const openedFilesScene = openedFilesSceneWith()

const inFile = (path: string, locator: Locator.Locator) => Locator.inside(Locator.attr('data-diff-file', path), locator)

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
        { settings: { wrapLines: false } },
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
      const s = yield* filesSceneWith({ wrapLines: false }, [makePullRequestFile()])
      s.expect(inFile('src/queue.ts', Locator.attr('data-diff-patch'))).toHaveAttribute('data-diff-wrap', 'off')
    }),
  )

  it.effect('follows a wrap change from another panel without writing it back', () =>
    Effect.gen(function* () {
      const s = yield* filesScene([makePullRequestFile()])
      s.subscription('diff-settings-changes', PullRequestDetailPanelMessage.ReceivedDiffSettings({ settings: { wrapLines: false } }))
        .expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toHaveAttribute('data-diff-wrap', 'off')
      expect(s.pending.some(entry => entry.command.name === 'pr-cockpit/KeepDiffSettings')).toBe(false)
      s.subscription('diff-settings-changes', PullRequestDetailPanelMessage.ReceivedDiffSettings({ settings: { wrapLines: true } }))
        .expect(inFile('src/queue.ts', Locator.attr('data-diff-patch')))
        .toHaveAttribute('data-diff-wrap', 'on')
    }),
  )
})
