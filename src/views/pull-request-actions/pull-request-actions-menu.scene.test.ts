import { Html, HtmlSubscription } from '@effect/ui/html'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Subscription, UiSchema } from '@effect/ui'
import { Locator } from '@effect/ui/testing'
import { Dialog, DialogEvents } from '@effect/ui-kit'
import { describe, expect, it } from '@effect/vitest'
import { Effect, Schema, Stream } from 'effect'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import { makePullRequestDetail, FIXTURE_HEAD_SHA } from '../../testing/pull-request-fixtures.ts'
import { MoveFocusWithArrows } from '../pull-requests/move-focus-with-arrows.ts'
import { inlineConfirmExpiredKey, inlineConfirmForScope, inlineConfirmSubscriptions, InlineConfirmState } from './inline-confirm.ts'
import {
  initialPullRequestActionsMenuState,
  PULL_REQUEST_ACTIONS_MENU_ID,
  PullRequestActionsMenu,
  PullRequestActionsMenuChoice,
  PullRequestActionsMenuMessage,
  pullRequestActionsMenuEntries,
  PullRequestActionsMenuState,
  pullRequestActionsMenuTransition,
} from './pull-request-actions-menu.ts'
import type { PullRequestActionsMenuRow } from './pull-request-actions-menu.ts'

const scopeKey = 'github.com/octo-org/octo-repo#7'
const otherScopeKey = 'github.com/octo-org/octo-repo#8'
const seenHead = FIXTURE_HEAD_SHA
const harnessKey = Subscription.keyOf('harness', [])

const enableAutoMerge = PullRequestAction.cases['enable-auto-merge'].make({ method: 'squash', expectedHeadSha: seenHead })
const deleteBranch = PullRequestAction.cases['delete-branch'].make({ expectedHeadSha: seenHead })
const revert = PullRequestAction.cases.revert.make({})

const entries: ReadonlyArray<PullRequestActionsMenuRow> = [
  {
    _tag: 'Entry',
    id: 'enable-auto-merge',
    label: 'Enable auto-merge',
    icon: 'icon-merge',
    tone: 'normal',
    confirmWords: 'Confirm auto-merge?',
    pendingWords: 'Enabling…',
    runs: 'enable-auto-merge',
    choice: PullRequestActionsMenuChoice.cases.Run.make({ action: enableAutoMerge }),
  },
  { _tag: 'Separator', id: 'separator-1' },
  {
    _tag: 'Entry',
    id: 'delete-branch',
    label: 'Delete branch',
    secondLine: 'feature-7',
    tone: 'destructive',
    pendingWords: 'Deleting branch…',
    runs: 'delete-branch',
    choice: PullRequestActionsMenuChoice.cases.Run.make({ action: deleteBranch }),
  },
  {
    _tag: 'Entry',
    id: 'revert',
    label: 'Revert changes',
    tone: 'normal',
    confirmWords: 'Confirm revert?',
    confirmTone: 'destructive',
    pendingWords: 'Reverting…',
    runs: 'revert',
    choice: PullRequestActionsMenuChoice.cases.Run.make({ action: revert }),
  },
]

const HarnessMessage = UiSchema.TaggedEnum({
  GotMenu: { message: PullRequestActionsMenuMessage },
  ChangedPullRequest: { scopeKey: Schema.String },
  SetRunning: { action: Schema.NullOr(PullRequestAction) },
  SetDisabled: { disabled: Schema.Boolean },
})

const HarnessModel = Schema.Struct({
  scopeKey: Schema.String,
  actionsMenu: PullRequestActionsMenuState,
  chosen: Schema.NullOr(PullRequestActionsMenuChoice),
  running: Schema.NullOr(PullRequestAction),
  disabled: Schema.Boolean,
})

const got = (message: PullRequestActionsMenuMessage) => HarnessMessage.GotMenu({ message })

const Harness = Html.component({
  name: 'ActionsMenuHarness',
  model: HarnessModel,
  message: HarnessMessage,
}).make({
  init: () => ({ scopeKey, actionsMenu: initialPullRequestActionsMenuState, chosen: null, running: null, disabled: false }),
  subscriptions: $ => {
    const { scopeKey: scope, actionsMenu } = $.model
    const active = inlineConfirmForScope(actionsMenu.confirm, scope)
    return [
      Subscription.make('harness', [], () => Stream.never),
      ...(active === null
        ? []
        : [
            HtmlSubscription.onDocument('keydown', ({ key: pressed, defaultPrevented }) =>
              pressed === 'Escape' && !defaultPrevented ? got(PullRequestActionsMenuMessage.Disarmed()) : undefined,
            ),
            HtmlSubscription.onWindow('blur', () => got(PullRequestActionsMenuMessage.Disarmed())),
          ]),
      ...inlineConfirmSubscriptions(actionsMenu.confirm, scope, {
        expired: state => got(PullRequestActionsMenuMessage.Expired({ scopeKey: state.scopeKey, actionId: state.actionId })),
        disarmed: () => got(PullRequestActionsMenuMessage.Disarmed()),
      }),
    ]
  },
  update: {
    GotMenu: ($, { message }) => {
      const transition = pullRequestActionsMenuTransition($.model.actionsMenu, $.model.scopeKey, message)
      if (transition.chosen !== null) {
        return $.evolve({ actionsMenu: transition.state, chosen: transition.chosen })
      }
      return transition.state === $.model.actionsMenu ? $.model : $.evolve({ actionsMenu: transition.state })
    },
    ChangedPullRequest: ($, { scopeKey: nextScope }) => $.evolve({ scopeKey: nextScope, actionsMenu: initialPullRequestActionsMenuState, chosen: null }),
    SetRunning: ($, { action }) => $.evolve({ running: action }),
    SetDisabled: ($, { disabled }) => $.evolve({ disabled }),
  },
  view: (h, model) =>
    h.div(
      PullRequestActionsMenu(h, {
        open: model.actionsMenu.open,
        scopeKey: model.scopeKey,
        confirm: model.actionsMenu.confirm,
        entries,
        runningAction: model.running,
        disabled: model.disabled,
        messages: {
          opened: HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Opened() }),
          closed: HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Closed() }),
          armed: (armedScope, actionId) => HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Armed({ scopeKey: armedScope, actionId }) }),
          disarmed: () => HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Disarmed() }),
          chosen: (chosenScope, actionId, choice) =>
            HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Chosen({ scopeKey: chosenScope, actionId, choice }) }),
        },
      }),
      h.p
        .attr('data-harness-chosen', model.chosen === null ? '' : model.chosen._tag === 'Run' ? model.chosen.action._tag : model.chosen._tag)
        .children(model.chosen === null ? 'none' : model.chosen._tag === 'Run' ? model.chosen.action._tag : model.chosen._tag),
      h.p
        .attr('data-harness-confirm', model.actionsMenu.confirm === null ? '' : model.actionsMenu.confirm.actionId)
        .children(model.actionsMenu.confirm === null ? 'none' : model.actionsMenu.confirm.actionId),
    ),
})

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })
const menuButton = (name: string | RegExp) => HtmlLocator.role('button', { name, hidden: true })
const menu = Locator.attr('data-pr-actions-menu')
const chosenText = Locator.attr('data-harness-chosen')
const confirmText = Locator.attr('data-harness-confirm')
const pointerDown = { button: 0, x: 0, y: 0, shift: false, ctrl: false, alt: false, meta: false, pointerType: 'mouse' } as const

const openMenu = () =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(Harness, {})
    return s.childEmit(Dialog, PULL_REQUEST_ACTIONS_MENU_ID, DialogEvents.RequestedOpen({ triggerId: null })).expectMount(MoveFocusWithArrows({}))
  })

const armedMenu = () =>
  Effect.gen(function* () {
    const s = yield* openMenu()
    s.click(menuButton('Enable auto-merge')).expect(menuButton('Confirm auto-merge?')).toExist().expect(menuButton('Enable auto-merge')).toBeAbsent()
    return s
  })

type MenuScene = Effect.Success<ReturnType<typeof openMenu>>

const expectDisarmed = (s: MenuScene) => s.expect(menuButton('Confirm auto-merge?')).toBeAbsent().expect(menuButton('Enable auto-merge')).toExist()

describe('PullRequestActionsMenu', () => {
  it('keeps the entry list empty for now, until an action adds its entry', () => {
    const detail = makePullRequestDetail({ number: 7 })
    expect(
      pullRequestActionsMenuEntries(detail, {
        capabilities: { actions: [], mergeMethods: [] },
        actionState: { running: null, outcome: null, lastAction: null },
        selectedMergeMethod: 'squash',
      }),
    ).toEqual([])
  })

  it.effect('opens with entries, separators, icons and second lines, and chooses an entry without inline confirm', () =>
    Effect.gen(function* () {
      const s = yield* openMenu()
      s.expect(menu)
        .toExist()
        .expect(button('More pull request actions'))
        .toHaveAttribute('aria-haspopup', 'dialog')
        .expect(menuButton('Enable auto-merge'))
        .toExist()
        .expect(menuButton(/Delete branch/u))
        .toExist()
        .expect(Locator.text('feature-7'))
        .toExist()
        .expect(Locator.attr('role', 'separator'))
        .toExist()
        .click(menuButton(/Delete branch/u))
        .expect(menu)
        .toBeAbsent()
        .expect(chosenText)
        .toHaveAttribute('data-harness-chosen', 'delete-branch')
    }),
  )

  it.effect('arms on the first click, confirms on the second click of the same entry, and closes the menu', () =>
    Effect.gen(function* () {
      const s = yield* openMenu()
      s.click(menuButton('Enable auto-merge'))
        .expect(menuButton('Confirm auto-merge?'))
        .toExist()
        .expect(Locator.attr('data-pr-inline-confirm-armed', 'enable-auto-merge'))
        .toExist()
        .click(menuButton('Confirm auto-merge?'))
        .expect(menu)
        .toBeAbsent()
        .expect(menuButton('Confirm auto-merge?'))
        .toBeAbsent()
        .expect(chosenText)
        .toHaveAttribute('data-harness-chosen', 'enable-auto-merge')
        .expect(confirmText)
        .toHaveAttribute('data-harness-confirm', '')
    }),
  )

  it.effect('re-arms on pressing a different confirm entry and shows its pending words while it runs', () =>
    Effect.gen(function* () {
      const s = yield* openMenu()
      s.click(menuButton('Enable auto-merge'))
        .expect(menuButton('Confirm auto-merge?'))
        .toExist()
        .click(menuButton('Revert changes'))
        .expect(menuButton('Confirm revert?'))
        .toExist()
        .expect(Locator.attr('data-pr-inline-confirm-armed', 'revert'))
        .toExist()
        .expect(menuButton('Confirm auto-merge?'))
        .toBeAbsent()

      const running = yield* openMenu()
      running.subscription(harnessKey, HarnessMessage.SetRunning({ action: enableAutoMerge }))
      running.expect(menuButton('Enabling…')).toHaveAttribute('aria-busy', 'true').expect(menuButton('Enable auto-merge')).toBeAbsent()

      const disabled = yield* openMenu()
      disabled.subscription(harnessKey, HarnessMessage.SetDisabled({ disabled: true }))
      disabled
        .expect(menuButton('Enable auto-merge'))
        .toBeDisabled()
        .expect(menuButton(/Delete branch/u))
        .toBeDisabled()
        .expect(menuButton('Revert changes'))
        .toBeDisabled()
    }),
  )

  it.effect('disarms on a pointer press outside, Escape, window blur, element blur, three seconds and another pull request', () =>
    Effect.gen(function* () {
      const outside = yield* armedMenu()
      outside.fire(menu, 'pointerdown', pointerDown)
      expectDisarmed(outside)

      const escape = yield* armedMenu()
      escape.fireDocument('keydown', { key: 'Escape' })
      expectDisarmed(escape)

      const blurredWindow = yield* armedMenu()
      blurredWindow.fireWindow('blur')
      expectDisarmed(blurredWindow)

      const blurredElement = yield* armedMenu()
      blurredElement.blur(menuButton('Confirm auto-merge?'))
      expectDisarmed(blurredElement)

      const expired = yield* armedMenu()
      const armed = { scopeKey, actionId: 'enable-auto-merge' }
      expired.subscription(inlineConfirmExpiredKey(armed), HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Expired(armed) }))
      expectDisarmed(expired)

      const moved = yield* armedMenu()
      moved
        .subscription(harnessKey, HarnessMessage.ChangedPullRequest({ scopeKey: otherScopeKey }))
        .expect(menu)
        .toBeAbsent()
        .expect(confirmText)
        .toHaveAttribute('data-harness-confirm', '')
        .subscription(harnessKey, HarnessMessage.ChangedPullRequest({ scopeKey }))
        .subscription(harnessKey, HarnessMessage.GotMenu({ message: PullRequestActionsMenuMessage.Opened() }))
        .expectMount(MoveFocusWithArrows({}))
      expectDisarmed(moved)
    }),
  )

  it('stores the armed confirmation keyed by the pull request scope in the menu state schema', () => {
    const state = { scopeKey, actionId: 'revert' }
    const decoded = Schema.decodeSync(InlineConfirmState)(state)
    expect(decoded).toEqual(state)
    expect(pullRequestActionsMenuTransition({ open: true, confirm: null }, otherScopeKey, PullRequestActionsMenuMessage.Armed(state))).toEqual({
      state: { open: true, confirm: null },
      chosen: null,
    })
    expect(
      pullRequestActionsMenuTransition({ open: true, confirm: state }, scopeKey, PullRequestActionsMenuMessage.Expired({ ...state, actionId: 'other' })),
    ).toEqual({
      state: { open: true, confirm: state },
      chosen: null,
    })
  })
})
