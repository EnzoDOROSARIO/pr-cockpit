import { Story } from '@effect/ui/testing'
import { IslandEvents } from '@notrecode/web-plugin'
import { describe, expect, it } from '@effect/vitest'
import { DateTime, Effect, Schema } from 'effect'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import {
  FIXTURE_HEAD_SHA,
  makePullRequestActivity,
  makePullRequestDetail,
  makePullRequestFile,
  makePullRequestTarget,
} from '../../testing/pull-request-fixtures.ts'
import { ReadPullRequestViewedFiles } from '../pull-request-viewed-files/viewed-files-commands.ts'
import { ViewedFilesMessage } from '../pull-request-viewed-files/viewed-files-message.ts'
import { makeFoundActivityPage, makeFoundChecksPage, makeFoundDetailPage, settleActivityRead, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { noReviewDrafts } from '../pull-request-review/review-drafts-change.ts'
import { reviewing } from '../pull-request-review/review-context.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import {
  HighlightPullRequestFiles,
  PullRequestDetailPanel,
  ReadMorePullRequestFiles,
  ReadPullRequestActivity,
  ReadPullRequestChecks,
  ReadPullRequestDetail,
  ReadPullRequestFiles,
  ReadPullRequestLinkedThreads,
  ReadPullRequestPanelParams,
  RestoreReviewDrafts,
} from './pull-request-detail-panel.ts'
import { gotViewedFilesMessage, PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'
import { highlightToneSources, toneSourcesOf } from './pull-request-file-tones.ts'

const target = makePullRequestTarget(7)
const head = FIXTURE_HEAD_SHA
const pushedHead = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567'
const fetchedAt = DateTime.makeUnsafe(PAGE_RECEIVED_AT)
const detail = makePullRequestDetail({ number: 7, title: 'Many files', headSha: head, changeSize: { additions: 10, deletions: 2, changedFiles: 7 } })
const pushedDetail = makePullRequestDetail({
  number: 7,
  title: 'Many files',
  headSha: pushedHead,
  changeSize: { additions: 10, deletions: 2, changedFiles: 7 },
})
const activity = makePullRequestActivity({ headSha: head })
const fileOf = (path: string, overrides: Partial<Parameters<typeof makePullRequestFile>[0]> = {}) =>
  makePullRequestFile({ path, patch: null, additions: 1, deletions: 1, ...overrides })
const filesList = (prefix: string, count: number, start = 0): ReadonlyArray<PullRequestFile> =>
  Array.from({ length: count }, (_, index) => fileOf(`src/${prefix}${start + index}.ts`))
const found = (files: ReadonlyArray<PullRequestFile>, headSha = head, truncated = false) => ({
  _tag: 'Found' as const,
  files: { files, headSha, truncated },
  fetchedAt,
})

const ViewedReadArgs = Schema.Struct({
  pullRequest: PullRequestTarget,
  readSeq: Schema.Int,
  afterWrite: Schema.Int,
  after: Schema.optionalKey(Schema.NullOr(Schema.String)),
})

const answerPendingViewed = (s: Effect.Success<ReturnType<typeof openStory>>, headSha = head) => {
  const entry = s.pending.find(each => each.command.name === 'pr-cockpit/ReadPullRequestViewedFiles')
  if (entry === undefined) {
    return s
  }
  const args = Schema.decodeUnknownSync(ViewedReadArgs)(entry.command.args)
  return s.resolve(
    ReadPullRequestViewedFiles.make(args),
    gotViewedFilesMessage(
      ViewedFilesMessage.LoadedViewedFiles({
        pullRequest: args.pullRequest,
        readSeq: args.readSeq,
        afterWrite: args.afterWrite,
        output: { _tag: 'Found', viewedFiles: { headSha, states: {}, truncated: false }, fetchedAt },
      }),
    ),
  )
}

const openStory = () =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return s
  })

describe('PullRequestDetailPanel story: files past the first 300', () => {
  it.effect('moves the page entry and keeps later files and a page being read when the base becomes known late', () =>
    Effect.gen(function* () {
      const s = yield* openStory()
      s.resolve(ReadPullRequestChecks, PullRequestDetailPanelMessage.SucceededReadPullRequestChecks({ page: makeFoundChecksPage([], head) }))
      s.resolve(ReadPullRequestLinkedThreads, PullRequestDetailPanelMessage.SucceededReadPullRequestLinkedThreads({ output: { threads: [] } }))
      s.resolve(RestoreReviewDrafts, reviewing(ReviewMessage.RestoredDrafts({ drafts: noReviewDrafts, setAsideAs: null })))
      s.resolve(ReadPullRequestActivity, PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({ page: makeFoundActivityPage(activity) }))

      s.send(PullRequestDetailPanelMessage.SelectedView({ view: 'files' }))
      if (s.pending.some(entry => entry.command.name === 'pr-cockpit/ReadPullRequestActivity')) {
        settleActivityRead(s, activity)
      }
      s.resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: found(filesList('f', 3), head, true) }))
      answerPendingViewed(s)
      expect(s.model.filesBaseBranch).toBeNull()
      const oldKey = `github.com/octo-org/octo-repo#7||all:${head}`

      s.send(PullRequestDetailPanelMessage.ClickedLoadMoreFiles({ commitSha: null }))
      s.resolve(
        ReadMorePullRequestFiles,
        PullRequestDetailPanelMessage.SucceededReadMorePullRequestFiles({
          pullRequest: target,
          page: 4,
          expectedHeadSha: head,
          output: found(filesList('f', 2, 3), head, true),
        }),
      )
      expect(s.model.filePages.entries[oldKey]).toEqual({ nextPage: 5, loading: false, failure: null })
      s.send(PullRequestDetailPanelMessage.ClickedLoadMoreFiles({ commitSha: null }))
      expect(s.model.filePages.entries[oldKey]).toEqual({ nextPage: 5, loading: true, failure: null })

      s.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: makeFoundDetailPage(detail) })).emitted(
        IslandEvents.TitleChanged({ title: '#7 Many files' }),
      )
      if (s.pending.some(entry => entry.command.name === 'pr-cockpit/ReadPullRequestActivity')) {
        settleActivityRead(s, activity)
      }
      const newKey = `github.com/octo-org/octo-repo#7|main|all:${head}`
      expect(s.model.filesBaseBranch).toBe('main')
      expect(s.pending.some(entry => entry.command.name === 'pr-cockpit/ReadPullRequestFiles')).toBe(false)
      expect(s.model.filePages.entries[oldKey]).toBeUndefined()
      expect(s.model.filePages.entries[newKey]).toEqual({ nextPage: 5, loading: true, failure: null })
      expect(s.model.files._tag === 'Success' && s.model.files.value._tag === 'Found' && s.model.files.value.files.files).toHaveLength(5)

      s.resolve(
        ReadMorePullRequestFiles,
        PullRequestDetailPanelMessage.SucceededReadMorePullRequestFiles({
          pullRequest: target,
          page: 5,
          expectedHeadSha: head,
          output: found(filesList('f', 2, 5), head, false),
        }),
      )
      expect(s.model.files._tag === 'Success' && s.model.files.value._tag === 'Found' && s.model.files.value.files.files).toHaveLength(7)
      expect(s.model.filePages.entries[newKey]).toEqual({ nextPage: 6, loading: false, failure: null })
    }),
  )

  it.effect('drops tones of files a new head does not have', () =>
    Effect.gen(function* () {
      const tonePatch = '@@ -1 +1 @@\n-const a = 1\n+const a = 2'
      const toneFile = fileOf('src/tone.ts', { patch: tonePatch, additions: 1, deletions: 1 })
      const s = yield* openStory()
      settleDetailReads(s, { detail: makeFoundDetailPage(detail), checks: makeFoundChecksPage([], head), activity })
      s.send(PullRequestDetailPanelMessage.SelectedView({ view: 'files' }))
      if (s.pending.some(entry => entry.command.name === 'pr-cockpit/ReadPullRequestActivity')) {
        settleActivityRead(s, activity)
      }
      s.resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: found([toneFile], head, false) }))
      answerPendingViewed(s)
      const tones = yield* highlightToneSources(toneSourcesOf([toneFile]))
      const oldKey = `github.com/octo-org/octo-repo#7|main|all:${head}`
      s.resolve(HighlightPullRequestFiles, PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones, diffKey: oldKey }))
      expect(s.model.fileTones['src/tone.ts']).toBeDefined()

      s.send(PullRequestDetailPanelMessage.ClickedReviewNewCommits())
      settleDetailReads(s, {
        detail: makeFoundDetailPage(pushedDetail),
        checks: makeFoundChecksPage([], pushedHead),
        activity: makePullRequestActivity({ headSha: pushedHead }),
      })
      const otherFile = fileOf('src/other.ts', { additions: 1, deletions: 0 })
      s.resolve(ReadPullRequestFiles, PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output: found([otherFile], pushedHead, false) }))
      if (s.pending.some(entry => entry.command.name === 'pr-cockpit/HighlightPullRequestFiles')) {
        s.resolve(HighlightPullRequestFiles, PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones: {} }))
      }
      answerPendingViewed(s, pushedHead)
      expect(s.model.fileTones['src/tone.ts']).toBeUndefined()
    }),
  )
})
