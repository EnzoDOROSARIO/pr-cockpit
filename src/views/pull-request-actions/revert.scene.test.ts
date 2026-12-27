import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Dialog, DialogEvents } from '@effect/ui-kit'
import { describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import { ForgeHost } from '../../domain/forge-repository.ts'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import type { PullRequestDetailOverrides } from '../../testing/pull-request-fixtures.ts'
import { PullRequestDetailPanel, ReadPullRequestPanelParams, RunPullRequestAction } from '../pull-request-detail/pull-request-detail-panel.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { MoveFocusWithArrows } from '../pull-requests/move-focus-with-arrows.ts'
import { GITHUB_CAPABILITIES, makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PULL_REQUEST_ACTIONS_MENU_ID } from './pull-request-actions-menu.ts'

const target = makePullRequestTarget(7)
const head = 'df52a2691ec8df8e545c0762920b09795c74d3d2'
const revert = PullRequestAction.cases.revert.make({})

const detailOf = (overrides: PullRequestDetailOverrides = {}): PullRequestDetail =>
  makePullRequestDetail({
    number: 7,
    title: 'Add the merge queue',
    headBranch: 'merge-queue',
    baseBranch: 'main',
    headSha: head,
    ...overrides,
  })

const mergedOf = (overrides: PullRequestDetailOverrides = {}) =>
  detailOf({
    state: 'merged',
    mergedAt: '2026-12-13T10:00:00Z',
    closedAt: '2026-12-13T10:00:00Z',
    merge: {
      status: 'clean',
      allowedMergeMethods: ['squash', 'rebase'],
      defaultMergeMethod: 'squash',
      viewerPermissions: ['merge', 'ready', 'close', 'reopen', 'revert'],
      autoMergeAllowed: true,
    },
    ...overrides,
  })

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const menuButton = (name: string | RegExp) => HtmlLocator.role('button', { name, hidden: true })
const menu = Locator.attr('data-pr-actions-menu')
const outcome = Locator.attr('data-pr-action-outcome')

const sceneOf = (detail: PullRequestDetail, capabilities: ForgeCapabilities = GITHUB_CAPABILITIES) =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail, undefined, capabilities), linkedThreads: [] })
  })

type Scene = Effect.Success<ReturnType<typeof sceneOf>>

const openMenu = (s: Scene) =>
  s.childEmit(Dialog, PULL_REQUEST_ACTIONS_MENU_ID, DialogEvents.RequestedOpen({ triggerId: null })).expectMount(MoveFocusWithArrows({}))

const settleAfterAction = (s: Scene, detail: PullRequestDetail, capabilities: ForgeCapabilities = GITHUB_CAPABILITIES) =>
  settleDetailReads(s, { detail: makeFoundDetailPage(detail, undefined, capabilities), linkedThreads: [] })

const lostMessage =
  'GitHub did not confirm whether the revert pull request for octo-org/octo-repo#7 was opened. The result is unknown: look at the pull request list first before you try again.'

describe('Revert changes menu entry', () => {
  it.effect('is offered only on a merged pull request when the forge and the viewer allow reverting', () =>
    Effect.gen(function* () {
      const open = yield* sceneOf(detailOf())
      open.expect(button('More pull request actions')).toBeAbsent()

      const closed = yield* sceneOf(detailOf({ state: 'closed', closedAt: '2026-12-13T10:00:00Z' }))
      closed.expect(button('More pull request actions')).toBeAbsent()

      const noRight = yield* sceneOf(
        mergedOf({
          merge: {
            status: 'clean',
            allowedMergeMethods: ['squash'],
            defaultMergeMethod: 'squash',
            viewerPermissions: ['merge', 'ready'],
            autoMergeAllowed: true,
          },
        }),
      )
      noRight.expect(button('More pull request actions')).toBeAbsent()

      const noCapability = yield* sceneOf(mergedOf(), { actions: ['merge', 'ready', 'close', 'reopen'], mergeMethods: ['squash', 'rebase'] })
      noCapability.expect(button('More pull request actions')).toBeAbsent()

      const merged = yield* sceneOf(mergedOf())
      const opened = openMenu(merged)
      opened.expect(menu).toExist().expect(menuButton('Revert changes')).toExist()
    }),
  )

  it.effect('arms on Revert changes, confirms on a second click, sends revert once and shows the success note', () =>
    Effect.gen(function* () {
      const s = yield* sceneOf(mergedOf())
      openMenu(s)
        .expect(menuButton('Revert changes'))
        .toExist()
        .click(menuButton('Revert changes'))
        .expect(menuButton('Confirm revert?'))
        .toExist()
        .expect(Locator.attr('data-pr-inline-confirm-armed', 'revert'))
        .toExist()
        .click(menuButton('Confirm revert?'))
        .expectExact(RunPullRequestAction.make({ pullRequest: target, action: revert }))
        .expect(menu)
        .toBeAbsent()
      s.expect(button('Reverting…')).toHaveAttribute('disabled', '')
      s.resolve(
        RunPullRequestAction,
        PullRequestDetailPanelMessage.SucceededRunPullRequestAction({ pullRequest: target, action: revert, output: { _tag: 'Done' } }),
      )
        .expect(outcome)
        .toHaveText('Revert pull request opened')
      settleAfterAction(s, mergedOf())
    }),
  )

  it.effect('shows a refused revert with T3’s failure title and reason', () =>
    Effect.gen(function* () {
      const s = yield* sceneOf(mergedOf())
      openMenu(s).click(menuButton('Revert changes')).click(menuButton('Confirm revert?'))
      s.resolve(
        RunPullRequestAction,
        PullRequestDetailPanelMessage.SucceededRunPullRequestAction({
          pullRequest: target,
          action: revert,
          output: { _tag: 'Blocked', message: 'The base branch changed.' },
        }),
      )
        .expect(HtmlLocator.role('alert'))
        .toHaveText('Could not open a revert pull request: The base branch changed.')
      settleAfterAction(s, mergedOf())
    }),
  )

  it.effect('offers no Retry after a lost revert answer and says the result is unknown, to look at the pull request list first', () =>
    Effect.gen(function* () {
      const s = yield* sceneOf(mergedOf())
      openMenu(s).click(menuButton('Revert changes')).click(menuButton('Confirm revert?'))
      s.resolve(
        RunPullRequestAction,
        PullRequestDetailPanelMessage.SucceededRunPullRequestAction({
          pullRequest: target,
          action: revert,
          output: { _tag: 'ForgeRequestFailed', host: ForgeHost.make('github.com'), forgeName: 'GitHub', message: lostMessage },
        }),
      )
        .expect(outcome)
        .toHaveAttribute('data-pr-action-outcome', 'failed')
        .expect(HtmlLocator.role('alert'))
        .toHaveText(`Could not open a revert pull request: GitHub could not do it: ${lostMessage}`)
        .expect(button('Retry'))
        .toBeAbsent()
      settleAfterAction(s, mergedOf())
    }),
  )
})
