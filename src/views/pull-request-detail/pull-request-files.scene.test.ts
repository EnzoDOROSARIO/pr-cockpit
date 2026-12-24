import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { DateTime, Effect } from 'effect'
import type { PullRequestFilesOutput } from '../../contracts/pull-request-files-contract.ts'
import { ForgeHost } from '../../domain/forge-repository.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { makePullRequestDetail, makePullRequestFile, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { PullRequestFilesUnreadable } from '../queries/get-pull-request-files.ts'
import { makeFoundDetailPage, settleActivityRead, settleDetailReads, settleDraftsRestored } from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import {
  HighlightPullRequestFiles,
  PullRequestDetailPanel,
  ReadPullRequestActivity,
  ReadPullRequestFiles,
  ReadPullRequestPanelParams,
  RestoreReviewDrafts,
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

const summaryScene = Effect.gen(function* () {
  const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
  s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
  return settleDetailReads(s, { detail: makeFoundDetailPage(detail) })
})

const filesButton = HtmlLocator.role('button', { name: 'Files changed (5)' })

/** What the page's highlighter (its test stand-in) answers for `files`. */
const tonedFiles = (files: ReadonlyArray<PullRequestFile>) =>
  Effect.map(highlightToneSources(toneSourcesOf(files)), tones => PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones }))

/** Opens Files changed, with a review nobody has started; the diffs are still being read. */
const openedFilesScene = Effect.map(summaryScene, s => settleDraftsRestored(settleActivityRead(s.click(filesButton))))

const filesScene = (files: ReadonlyArray<PullRequestFile>, truncated = false) =>
  Effect.gen(function* () {
    const s = yield* openedFilesScene
    const read = s.resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: foundFiles(files, truncated) }))
    return toneSourcesOf(files).length === 0 ? read : read.resolve(HighlightPullRequestFiles, yield* tonedFiles(files))
  })

const inFile = (path: string, locator: Locator.Locator) => Locator.inside(Locator.attr('data-diff-file', path), locator)

describe('Pull request panel: files changed', () => {
  it.effect('reads the diffs only once Files changed is pressed, and shows them in place of the summary', () =>
    Effect.gen(function* () {
      const s = yield* summaryScene
      s.expect(HtmlLocator.role('heading', { name: 'Description' })).toExist()

      s.click(filesButton).expectExact(
        ReadPullRequestActivity.make({ pullRequest: target }),
        RestoreReviewDrafts.make({ pullRequest: target }),
        ReadPullRequestFiles.make({ pullRequest: target }),
      )
      settleDraftsRestored(settleActivityRead(s))
        .expect(HtmlLocator.role('status', { name: 'Loading the changed files' }))
        .toExist()
        .expect(HtmlLocator.role('heading', { name: 'Description' }))
        .toBeAbsent()
        .resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: foundFiles([makePullRequestFile()]) }))
        .resolve(HighlightPullRequestFiles, yield* tonedFiles([makePullRequestFile()]))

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
          makePullRequestFile({ ...none, path: 'logo.png', status: 'added' }),
          makePullRequestFile({ ...none, path: 'schema.json', additions: 300 }),
        ],
        true,
      )

      s.expect(inFile('new.ts', Locator.tag('button')))
        .toHaveText('old.ts → new.tsrenamed+0−0')
        .expect(inFile('new.ts', Locator.attr('data-diff-status')))
        .toHaveText('renamed')
        .expect(inFile('new.ts', Locator.attr('data-diff-missing')))
        .toHaveText('Moved without changes.')
        .expect(inFile('logo.png', Locator.attr('data-diff-missing')))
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
})
