import { Story } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import type { PullRequestMergeFacts } from '../../domain/pull-request-detail.ts'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { AutoMergeMessage } from '../pull-request-actions/auto-merge-state.ts'
import { GITHUB_CAPABILITIES, makeFoundChecksPage, makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PullRequestDetailPanel, ReadPullRequestPanelParams } from './pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const seenHead = 'df52a2691ec8df8e545c0762920b09795c74d3d2'
const capabilities: ForgeCapabilities = {
  actions: [...GITHUB_CAPABILITIES.actions, 'enable-auto-merge', 'disable-auto-merge'],
  mergeMethods: ['merge', 'squash', 'rebase'],
}
const merge: PullRequestMergeFacts = {
  status: 'blocked',
  allowedMergeMethods: ['merge', 'squash', 'rebase'],
  defaultMergeMethod: 'squash',
  viewerPermissions: ['merge', 'ready', 'close', 'reopen', 'enable-auto-merge', 'disable-auto-merge'],
  autoMergeAllowed: true,
}
const detailOf = (number: number) => makePullRequestDetail({ number, title: `Pull request ${number}`, headSha: seenHead, merge })

const storyWith = () =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, {
      detail: makeFoundDetailPage(detailOf(7), undefined, capabilities),
      checks: makeFoundChecksPage([], seenHead),
    })
  })

const moveToOther = (s: Effect.Success<ReturnType<typeof storyWith>>) => {
  s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
  return settleDetailReads(s, {
    detail: makeFoundDetailPage(detailOf(8), undefined, capabilities),
    checks: makeFoundChecksPage([], seenHead),
  })
}

describe('auto-merge state across pull requests', () => {
  it.effect('resets the selected merge method when another pull request is shown', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(PullRequestDetailPanelMessage.GotAutoMergeMessage({ message: AutoMergeMessage.SelectedMethod({ method: 'rebase' }) }))
      expect(s.model.autoMerge.selectedMethod).toBe('rebase')
      const moved = moveToOther(s)
      expect(moved.model.autoMerge).toEqual({ selectedMethod: null, armedHeadSha: null })
    }),
  )

  it.effect('disarms the auto-merge confirmation when another pull request is shown', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(PullRequestDetailPanelMessage.GotAutoMergeMessage({ message: AutoMergeMessage.PressedEnableAutoMerge() }))
      expect(s.model.autoMerge.armedHeadSha).toBe(seenHead)
      expect(s.model.actionsMenu.confirm).toEqual({ scopeKey: 'github.com/octo-org/octo-repo#7', actionId: 'enable-auto-merge' })
      const moved = moveToOther(s)
      expect(moved.model.autoMerge).toEqual({ selectedMethod: null, armedHeadSha: null })
      expect(moved.model.actionsMenu.confirm).toBeNull()
      expect(moved.pending.some(entry => entry.command.name === 'pr-cockpit/RunPullRequestAction')).toBe(false)
    }),
  )
})
