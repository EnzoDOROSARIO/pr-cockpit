import { HtmlCommand } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { IslandEvents } from '@notrecode/web-plugin'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeFoundChecksPage, makeFoundDetailPage, settleDetailReads } from '../testing/pull-request-detail-pages.ts'
import { PullRequestDetailPanel, ReadPullRequestDetail, ReadPullRequestPanelParams } from './pull-request-detail-panel.ts'
import { gotTitleEditMessage, PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { writePullRequestPanelParams } from './pull-request-panel-params.ts'
import { EditPullRequestTitle } from './pull-request-title-edit-commands.ts'
import { initialTitleEditState, TitleEditMessage } from './pull-request-title-edit.ts'
import type { TitleSaveRequest } from './pull-request-title-edit.ts'

const target = makePullRequestTarget(7)
const otherTarget = makePullRequestTarget(8)
const detail = makePullRequestDetail({ number: 7, title: 'Add the merge queue' })
const otherDetail = makePullRequestDetail({ number: 8, title: 'Another pull request' })

const storyWith = () =>
  Effect.gen(function* () {
    const s = yield* Story.make(PullRequestDetailPanel, {})
    s.resolve(ReadPullRequestPanelParams, PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(target) }))
    return settleDetailReads(s, { detail: makeFoundDetailPage(detail), checks: makeFoundChecksPage([], detail.headSha), linkedThreads: [] })
  })

const titleMessage = (message: TitleEditMessage) => PullRequestDetailPanelMessage.GotTitleEditMessage({ message })

const openAndSave = () =>
  Effect.gen(function* () {
    const s = yield* storyWith()
    s.send(titleMessage(TitleEditMessage.ClickedEdit({ title: 'Add the merge queue' })))
    s.resolve(HtmlCommand.Focus, { found: true })
    s.send(titleMessage(TitleEditMessage.TypedTitle({ text: 'New title' })))
    s.send(titleMessage(TitleEditMessage.ClickedSave())).emitted(IslandEvents.TitleChanged({ title: '#7 New title' }))
    const request: TitleSaveRequest = {
      pullRequest: target,
      saveId: 1,
      title: 'New title',
      draft: 'New title',
      expectedTitle: 'Add the merge queue',
    }
    expect(s.current.pending.find(each => each.command.name === 'pr-cockpit/EditPullRequestTitle')?.command.args).toEqual(request)
    s.resolve(HtmlCommand.Focus, { found: true })
    return { s, request }
  })

const settleOther = (s: Effect.Success<ReturnType<typeof storyWith>>) => {
  s.send(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params: writePullRequestPanelParams(otherTarget) }))
  return settleDetailReads(s, {
    detail: makeFoundDetailPage(otherDetail),
    checks: makeFoundChecksPage([], otherDetail.headSha),
    linkedThreads: [],
  })
}

describe('PullRequestDetailPanel title edit story', () => {
  it.effect('closes the editor without writing when another pull request opens in the panel', () =>
    Effect.gen(function* () {
      const s = yield* storyWith()
      s.send(titleMessage(TitleEditMessage.ClickedEdit({ title: 'Add the merge queue' })))
      s.resolve(HtmlCommand.Focus, { found: true })
      s.send(titleMessage(TitleEditMessage.TypedTitle({ text: 'My draft' })))

      const moved = settleOther(s)
      expect(moved.model.titleEdit).toEqual(initialTitleEditState)
      expect(moved.pending.some(entry => entry.command.name === 'pr-cockpit/EditPullRequestTitle')).toBe(false)
      expect(moved.model.tabTitle).toBe('#8 Another pull request')
    }),
  )

  it.effect('drops a save answer that ends after the panel moved to another pull request', () =>
    Effect.gen(function* () {
      const { s, request } = yield* openAndSave()
      const moved = settleOther(s)
      expect(moved.model.titleEdit).toEqual(initialTitleEditState)
      moved.resolve(EditPullRequestTitle, gotTitleEditMessage(TitleEditMessage.SucceededSave({ request, output: { _tag: 'Done' } })))
      expect(moved.model.titleEdit).toEqual(initialTitleEditState)
      expect(moved.model.tabTitle).toBe('#8 Another pull request')
      expect(moved.current.emitted).toEqual([])
    }),
  )

  it.effect('does not reopen the old editor when a failed save ends after the panel moved on', () =>
    Effect.gen(function* () {
      const { s, request } = yield* openAndSave()
      const moved = settleOther(s)
      moved.resolve(EditPullRequestTitle, gotTitleEditMessage(TitleEditMessage.FailedSave({ request, message: 'Lost the connection' })))
      expect(moved.model.titleEdit).toEqual(initialTitleEditState)
      expect(moved.model.tabTitle).toBe('#8 Another pull request')
      expect(moved.current.emitted).toEqual([])
    }),
  )

  it.effect('follows a saved title in the page title, goes back when the save fails, and keeps the typed text in the reopened editor', () =>
    Effect.gen(function* () {
      const { s, request } = yield* openAndSave()
      expect(s.model.tabTitle).toBe('#7 New title')

      s.resolve(EditPullRequestTitle, gotTitleEditMessage(TitleEditMessage.FailedSave({ request, message: 'Lost the connection' }))).emitted(
        IslandEvents.TitleChanged({ title: '#7 Add the merge queue' }),
      )
      expect(s.model.tabTitle).toBe('#7 Add the merge queue')
      expect(s.model.titleEdit.editor).toMatchObject({
        draft: 'New title',
        expectedTitle: 'Add the merge queue',
        problem: { _tag: 'Failed', message: 'Lost the connection' },
      })
      expect(s.pending.some(entry => entry.command.name === 'HtmlCommand.focus')).toBe(true)
      s.resolve(HtmlCommand.Focus, { found: true })
    }),
  )

  it.effect('keeps the saved title shown when a detail read that left before the write returns the old title', () =>
    Effect.gen(function* () {
      const { s, request } = yield* openAndSave()
      s.resolve(EditPullRequestTitle, gotTitleEditMessage(TitleEditMessage.SucceededSave({ request, output: { _tag: 'Done' } })))

      s.send(PullRequestDetailPanelMessage.TickedDetailTimer())
      const stale = s.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: makeFoundDetailPage(detail) }))
      expect(stale.model.titleEdit.optimisticTitle).toBe('New title')
      expect(stale.model.tabTitle).toBe('#7 New title')
      expect(stale.current.emitted).toEqual([])

      const caughtUp = { ...detail, title: 'New title' }
      stale.send(PullRequestDetailPanelMessage.TickedDetailTimer())
      const fresh = stale.resolve(ReadPullRequestDetail, PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page: makeFoundDetailPage(caughtUp) }))
      expect(fresh.model.titleEdit.optimisticTitle).toBeNull()
      expect(fresh.model.tabTitle).toBe('#7 New title')
      expect(fresh.current.emitted).toEqual([])
    }),
  )
})
