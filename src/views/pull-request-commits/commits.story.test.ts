import { Story } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { DateTime, Effect } from 'effect'
import type { PullRequestCommitFiles } from '../../domain/pull-request-commits.ts'
import {
  FIXTURE_HEAD_SHA,
  makePullRequestActivity,
  makePullRequestCommit,
  makePullRequestDetail,
  makePullRequestFile,
  makePullRequestTarget,
} from '../../testing/pull-request-fixtures.ts'
import {
  HighlightPullRequestFiles,
  PullRequestDetailPanel,
  ReadPullRequestActivity,
  ReadPullRequestFiles,
  ReadPullRequestPanelParams,
} from '../pull-request-detail/pull-request-detail-panel.ts'
import { HighlightPullRequestCommitFiles, ReadPullRequestCommitFiles, ReadPullRequestCommits } from './commits-commands.ts'
import { gotViewedFilesMessage, PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { ReadPullRequestViewedFiles } from '../pull-request-viewed-files/viewed-files-commands.ts'
import { ViewedFilesMessage } from '../pull-request-viewed-files/viewed-files-message.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { highlightToneSources, toneSourcesOf } from '../pull-request-detail/pull-request-file-tones.ts'
import { ReviewMessage } from '../pull-request-review/pull-request-review-message.ts'
import { makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { CommitsMessage } from './commits-message.ts'
import { initialCommitsState } from './commits-state.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const sha1 = '1111111111111111111111111111111111111111'
const sha2 = '2222222222222222222222222222222222222222'
const shaHead = FIXTURE_HEAD_SHA
const detail = makePullRequestDetail({
  number: 7,
  title: 'Add the merge queue',
  headSha: shaHead,
  changeSize: { additions: 120, deletions: 8, changedFiles: 5 },
})
const activity = makePullRequestActivity({ headSha: shaHead })
const commit1 = makePullRequestCommit({ sha: sha1, message: 'First commit', author: 'ada' })
const commit2 = makePullRequestCommit({ sha: sha2, message: 'Second commit', author: 'grace' })
const commitHead = makePullRequestCommit({ sha: shaHead, message: 'Newest change', author: 'grace' })
const gotCommits = (message: CommitsMessage) => PullRequestDetailPanelMessage.GotCommitsMessage({ message })
const filesMessage = (files: ReadonlyArray<ReturnType<typeof makePullRequestFile>> = [makePullRequestFile()], headSha = shaHead) =>
  PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({
    output: {
      _tag: 'Found',
      files: { headSha, files, truncated: false },
      fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
    },
  })

const loadedCommitsMessage = () =>
  gotCommits(
    CommitsMessage.LoadedCommits({
      pullRequest: target,
      output: {
        _tag: 'Found',
        commits: { headSha: shaHead, commits: [commit1, commit2, commitHead], truncated: false },
        fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
      },
    }),
  )

const filesStory = () =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    settleDetailReads(s, { detail: makeFoundDetailPage(detail), activity })
    s.send(PullRequestDetailPanelMessage.SelectedView({ view: 'files' }))
    s.resolve(
      ReadPullRequestActivity,
      PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({
        page: { answer: { _tag: 'Found', activity, fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT) }, receivedAtMillis: PAGE_RECEIVED_AT },
      }),
    )
    const files = [makePullRequestFile()]
    s.resolve(ReadPullRequestFiles, filesMessage(files))
    const sources = toneSourcesOf(files)
    if (sources.length > 0) {
      s.resolve(HighlightPullRequestFiles, PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones: yield* highlightToneSources(sources) }))
    }
    s.resolve(
      ReadPullRequestViewedFiles,
      gotViewedFilesMessage(
        ViewedFilesMessage.LoadedViewedFiles({
          pullRequest: target,
          readSeq: 1,
          afterWrite: 0,
          output: {
            _tag: 'Found',
            viewedFiles: { headSha: shaHead, states: {}, truncated: false },
            fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
          },
        }),
      ),
    )
    s.send(gotCommits(CommitsMessage.OpenedChooser())).expectExact(ReadPullRequestCommits.make({ pullRequest: target }))
    s.resolve(ReadPullRequestCommits, loadedCommitsMessage())
    return s
  })

const chooseCommit = (s: Effect.Success<ReturnType<typeof filesStory>>, sha: string, files: PullRequestCommitFiles) =>
  Effect.gen(function* () {
    s.send(gotCommits(CommitsMessage.PickedCommit({ sha }))).expectExact(ReadPullRequestCommitFiles.make({ pullRequest: target, sha }))
    s.resolve(
      ReadPullRequestCommitFiles,
      gotCommits(
        CommitsMessage.LoadedCommitFiles({
          pullRequest: target,
          sha,
          output: { _tag: 'Found', commitFiles: files, fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT) },
        }),
      ),
    )
    const sources = toneSourcesOf(files.files)
    if (sources.length > 0) {
      s.resolve(HighlightPullRequestCommitFiles, gotCommits(CommitsMessage.HighlightedCommitFiles({ sha, tones: yield* highlightToneSources(sources) })))
    }
  })

const commitFiles = (sha: string, files: ReadonlyArray<ReturnType<typeof makePullRequestFile>> = [makePullRequestFile()]): PullRequestCommitFiles => ({
  sha,
  parentSha: sha1,
  isMerge: false,
  files,
  truncated: false,
})

describe('Pull request panel: commit choice story', () => {
  it.effect('never puts the chosen commit sha into the review state and keeps the chosen diff off the review', () =>
    Effect.gen(function* () {
      const s = yield* filesStory()
      yield* chooseCommit(s, sha2, commitFiles(sha2))
      expect(s.model.commits.chosen).toMatchObject({ _tag: 'Found', files: { sha: sha2 } })
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.OpenedDialog({ dialog: 'submit' }) }))
      expect(s.model.review.dialog).toBe('submit')
      expect(s.model.review.shownShas).not.toContain(sha2)
      expect(s.model.review.shownShas.every(sha => sha !== sha2)).toBe(true)
      expect(s.model.newestHead?.sha).toBe(shaHead)
      expect(s.model.heldHead).toBeNull()
      expect(s.model.detail).toMatchObject({ _tag: 'Success', value: { answer: { _tag: 'Found', detail: { headSha: shaHead } } } })
    }),
  )

  it.effect('does not stay armed and cannot be armed by quick approval while the commit chooser is open', () =>
    Effect.gen(function* () {
      const s = yield* filesStory()
      s.send(gotCommits(CommitsMessage.CancelledChooser()))
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.ClickedQuickApproval() }))
      expect(s.model.review.approvalArmedOn).toBe(shaHead)
      s.send(gotCommits(CommitsMessage.OpenedChooser())).expectExact(ReadPullRequestCommits.make({ pullRequest: target }))
      expect(s.model.review.approvalArmedOn).toBeNull()
      s.resolve(ReadPullRequestCommits, loadedCommitsMessage())
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.ClickedQuickApproval() }))
      expect(s.model.review.approvalArmedOn).toBeNull()
      s.send(gotCommits(CommitsMessage.CancelledChooser()))
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.ClickedQuickApproval() }))
      expect(s.model.review.approvalArmedOn).toBe(shaHead)
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.CancelledQuickApproval() }))
      expect(s.model.review.approvalArmedOn).toBeNull()
    }),
  )

  it.effect('leads from See the changes (ShowFiles) on one commit to all changes', () =>
    Effect.gen(function* () {
      const s = yield* filesStory()
      yield* chooseCommit(s, sha2, commitFiles(sha2))
      expect(s.model.commits.chosen).toMatchObject({ _tag: 'Found', files: { sha: sha2 } })
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.ClickedSeeChanges() }))
      s.resolve(
        ReadPullRequestViewedFiles,
        gotViewedFilesMessage(
          ViewedFilesMessage.LoadedViewedFiles({
            pullRequest: target,
            readSeq: 2,
            afterWrite: 0,
            output: {
              _tag: 'Found',
              viewedFiles: { headSha: shaHead, states: {}, truncated: false },
              fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
            },
          }),
        ),
      )
      expect(s.model.commits.chosen).toEqual({ _tag: 'AllChanges' })
      expect(s.model.commits.notice).toBeNull()
      expect(s.model.view).toBe('files')
    }),
  )

  it.effect('forgets the chosen commit when another pull request opens', () =>
    Effect.gen(function* () {
      const s = yield* filesStory()
      yield* chooseCommit(s, sha2, commitFiles(sha2))
      expect(s.model.commits.chosen).toMatchObject({ _tag: 'Found', files: { sha: sha2 } })

      const otherDetail = makePullRequestDetail({ number: 8, title: 'Another pull request', headSha: shaHead })
      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
      expect(s.model.commits).toEqual(initialCommitsState)
      expect(s.model.target).toEqual(otherTarget)
      settleDetailReads(s, { detail: makeFoundDetailPage(otherDetail), activity: makePullRequestActivity({ headSha: shaHead }) })
      const otherFiles = [makePullRequestFile({ path: 'src/other.ts' })]
      s.resolve(ReadPullRequestFiles, filesMessage(otherFiles, shaHead))
      const sources = toneSourcesOf(otherFiles)
      if (sources.length > 0) {
        s.resolve(HighlightPullRequestFiles, PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones: yield* highlightToneSources(sources) }))
      }
      s.resolve(
        ReadPullRequestViewedFiles,
        gotViewedFilesMessage(
          ViewedFilesMessage.LoadedViewedFiles({
            pullRequest: otherTarget,
            readSeq: 2,
            afterWrite: 0,
            output: {
              _tag: 'Found',
              viewedFiles: { headSha: shaHead, states: {}, truncated: false },
              fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
            },
          }),
        ),
      )
      expect(s.model.commits.chosen).toEqual({ _tag: 'AllChanges' })
      expect(s.model.commits.dialogOpen).toBe(false)
      expect(s.model.commits.notice).toBeNull()
    }),
  )
})
