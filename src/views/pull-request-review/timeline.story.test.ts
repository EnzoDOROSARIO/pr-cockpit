import { Story } from '@effect/ui/testing'
import { IslandEvents } from '@notrecode/web-plugin'
import { describe, expect, it } from '@effect/vitest'
import { DateTime, Effect } from 'effect'
import {
  FIXTURE_HEAD_SHA,
  makePullRequestActivity,
  makePullRequestDetail,
  makePullRequestTarget,
  makePullRequestTimeline,
  makeTimelineCommit,
} from '../../testing/pull-request-fixtures.ts'
import { CommitsMessage } from '../pull-request-commits/commits-message.ts'
import { ReadPullRequestCommitFiles } from '../pull-request-commits/commits-commands.ts'
import { defaultConversationChoice } from '../pull-request-conversation/conversation-choice.ts'
import { ConversationMessage } from '../pull-request-conversation/conversation-message.ts'
import {
  PullRequestDetailPanel,
  ReadPullRequestActivity,
  ReadPullRequestChecks,
  ReadPullRequestDetail,
  ReadPullRequestFiles,
  ReadPullRequestLinkedThreads,
  ReadPullRequestPanelParams,
} from '../pull-request-detail/pull-request-detail-panel.ts'
import { gotConversationMessage, PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { initialTimelineState } from '../pull-request-timeline/timeline-state.ts'
import { ReadPullRequestTimeline } from '../pull-request-timeline/timeline-commands.ts'
import { ReadPullRequestViewedFiles } from '../pull-request-viewed-files/viewed-files-commands.ts'
import { ViewedFilesMessage } from '../pull-request-viewed-files/viewed-files-message.ts'
import {
  makeFoundActivityPage,
  makeFoundChecksPage,
  makeFoundDetailPage,
  makeFoundTimelinePage,
  settleDetailReads,
} from '../testing/pull-request-detail-pages.ts'
import { PAGE_RECEIVED_AT } from '../testing/pull-request-list-pages.ts'
import { ReviewMessage } from './pull-request-review-message.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const sha = '1111111111111111111111111111111111111111'
const detail = makePullRequestDetail({
  number: 7,
  title: 'Add the merge queue',
  headSha: FIXTURE_HEAD_SHA,
  changeSize: { additions: 1, deletions: 0, changedFiles: 1 },
})
const activity = makePullRequestActivity({ headSha: detail.headSha })
const timeline = makePullRequestTimeline({
  events: [makeTimelineCommit({ id: 'commit-1', sha, message: 'Fix the queue', committedAt: '2026-12-10T09:30:00Z' })],
})
const choiceKey = 'conversation-choice:"github.com/octo-org/octo-repo#7"'
const activityPage = () => makeFoundActivityPage(activity)
const loaded = () => {
  const s = Story.make(PullRequestDetailPanel, {})
  return Effect.gen(function* () {
    const story = yield* s
    story.resolve(
      ReadPullRequestPanelParams,
      PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }),
    )
    settleDetailReads(story, { detail: makeFoundDetailPage(detail), activity })
    story.subscription(choiceKey, gotConversationMessage(ConversationMessage.LoadedConversationChoice({ choice: defaultConversationChoice })))
    return story
  })
}

const filesLoaded = () =>
  Effect.gen(function* () {
    const s = yield* loaded()
    s.send(PullRequestDetailPanelMessage.SelectedView({ view: 'files' }))
    s.resolve(ReadPullRequestActivity, PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({ page: activityPage() }))
    s.resolve(
      ReadPullRequestFiles,
      PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({
        output: {
          _tag: 'Found',
          files: { headSha: detail.headSha, files: [], truncated: false },
          fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
        },
      }),
    )
    if (s.current.pending.some(entry => entry.command.name === 'pr-cockpit/ReadPullRequestViewedFiles')) {
      s.resolve(
        ReadPullRequestViewedFiles,
        PullRequestDetailPanelMessage.GotViewedFilesMessage({
          message: ViewedFilesMessage.LoadedViewedFiles({
            pullRequest: target,
            readSeq: 1,
            afterWrite: 0,
            output: {
              _tag: 'Found',
              viewedFiles: { headSha: detail.headSha, states: {}, truncated: false },
              fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
            },
          }),
        }),
      )
    }
    return s
  })

const conversationWithFiles = () =>
  Effect.gen(function* () {
    const s = yield* filesLoaded()
    s.send(PullRequestDetailPanelMessage.SelectedView({ view: 'conversation' }))
    s.resolve(ReadPullRequestActivity, PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({ page: activityPage() }))
    s.resolve(
      ReadPullRequestTimeline,
      PullRequestDetailPanelMessage.SucceededReadPullRequestTimeline({
        pullRequest: target,
        before: null,
        page: makeFoundTimelinePage(timeline),
      }),
    )
    return s
  })

describe('Pull request timeline story', () => {
  it.effect('keeps shownShas when a commit is picked from the conversation with files loaded', () =>
    Effect.gen(function* () {
      const s = yield* conversationWithFiles()
      s.send(PullRequestDetailPanelMessage.GotReviewMessage({ message: ReviewMessage.OpenedDialog({ dialog: 'submit' }) }))
      const before = [...s.model.review.shownShas]
      expect(before).toEqual([detail.headSha])

      s.send(PullRequestDetailPanelMessage.ClickedTimelineCommit({ sha }))
      expect(s.model.view).toBe('files')
      expect(s.model.commits.chosen).toMatchObject({ _tag: 'Loading', sha })
      expect(s.model.review.shownShas).toEqual(before)

      s.resolve(
        ReadPullRequestCommitFiles,
        PullRequestDetailPanelMessage.GotCommitsMessage({
          message: CommitsMessage.LoadedCommitFiles({
            pullRequest: target,
            sha,
            output: {
              _tag: 'Found',
              commitFiles: { sha, parentSha: null, isMerge: false, files: [], truncated: false },
              fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
            },
          }),
        }),
      )
      s.resolve(ReadPullRequestActivity, PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({ page: activityPage() }))
      s.resolve(
        ReadPullRequestFiles,
        PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({
          output: {
            _tag: 'Found',
            files: { headSha: detail.headSha, files: [], truncated: false },
            fetchedAt: DateTime.makeUnsafe(PAGE_RECEIVED_AT),
          },
        }),
      )
      expect(s.model.review.shownShas).toEqual(before)
    }),
  )

  it.effect('puts the timeline back to unread when another pull request opens in the panel', () =>
    Effect.gen(function* () {
      const s = yield* conversationWithFiles()
      expect(s.model.timeline.read._tag).toBe('Found')
      s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
      expect(s.model.timeline).toEqual(initialTimelineState)
      const otherDetail = makePullRequestDetail({ number: 8, title: detail.title, headSha: detail.headSha })
      s.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: makeFoundDetailPage(otherDetail) })).emitted(
        IslandEvents.TitleChanged({ title: '#8 Add the merge queue' }),
      )
      s.resolve(ReadPullRequestChecks, PullRequestDetailPanelMessage.SucceededReadPullRequestChecks({ page: makeFoundChecksPage([], detail.headSha) }))
      s.resolve(ReadPullRequestLinkedThreads, PullRequestDetailPanelMessage.SucceededReadPullRequestLinkedThreads({ output: { threads: [] } }))
      s.resolve(
        ReadPullRequestActivity,
        PullRequestDetailPanelMessage.SucceededReadPullRequestActivity({ page: makeFoundActivityPage(makePullRequestActivity()) }),
      )
    }),
  )
})
