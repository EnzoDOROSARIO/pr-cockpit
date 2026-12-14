import { Command, Component, Mount, Subscription } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { IslandEvents, IslandParams } from '@notrecode/web-plugin'
import type { IslandModule } from '@notrecode/web-plugin'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { PanelParts } from '@notrecode/web-plugin/panel'
import { Duration, Effect, Option, Schema, Stream } from 'effect'
import { OPEN_PULL_REQUESTS_IN_MAIN, PULL_REQUEST_PANEL_KIND } from '../../../plugin/contracts/pr-cockpit-panels.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from '../../../plugin/contracts/pull-request-refresh-contracts.ts'
import { ProjectRef } from '../../../plugin/domain/forge-repository.ts'
import { RefreshButton } from '../components/refresh-button.ts'
import { css } from '../design/css.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { readProjects } from '../queries/list-projects.ts'
import { nextPullRequestListCursorOf, PullRequestListPages, PullRequestListUnreadable, readPullRequestListPage } from '../queries/list-pull-requests.ts'
import { readAgainEvery } from '../queries/read-again-every.ts'
import { answeredWith, failedWith, latestValueOf, notAskedAnswer, readingAnswer, RemoteAnswer } from '../queries/remote-answer.ts'
import { PanelFocusTarget, rememberFocusAfterRemount } from './focus-after-remount.ts'
import { LocatePanel } from './locate-panel.ts'
import { keepPullRequestListPage, recallPullRequestListPage } from './pull-request-list-memo.ts'
import { PullRequestListPanelMessage } from './pull-request-list-panel-message.ts'
import {
  defaultPullRequestListParams,
  ListPullRequestsArgs,
  PullRequestListParams,
  pullRequestListArgsKey,
  pullRequestListArgsOf,
  readPullRequestListParams,
  samePullRequestListParams,
  writePullRequestListParams,
} from './pull-request-list-params.ts'
import {
  displayPullRequestList,
  headerSummaryOf,
  LoadingRows,
  PullRequestListContent,
  PullRequestListMoreState,
  PullRequestListToolbar,
} from './pull-request-list-view.ts'

/**
 * The Pull requests panel (`pr-cockpit.pull-requests`): every pull request in the repositories of every NOTREcode
 * project, grouped by the viewer's involvement, filtered, sorted and searched, as a prebuilt Effect UI island. It fills
 * the main area's pane (`pageColumn: false`), its rows stretching to the pane's width.
 *
 * Its filters, sort and search are the panel's params (`PullRequestListParams`), kept with the layout through
 * `IslandEvents.ParamsChanged`, so a reload opens the list as it was left. The layout mounts the body again on new
 * params, so the panel sends them only on a deliberate change (a filter, the sort, Enter in the search box) and when the
 * window loses focus, never while a search is being typed; the first page read for each set of filters is kept in the
 * island's module (pull-request-list-memo.ts), which outlives the remount, so a filter seen moments ago draws at once;
 * and the focus is handed over to the new body (focus-after-remount.ts).
 *
 * The panel reads the server through Commands into its Model (`list`, `more`, `projects`), not through `@effect/ui`'s
 * `Query`, which the NOTREcode page does not lend a prebuilt island. A filter change reads at once, a typed search once
 * typing has held still for 250 ms (`ReadPullRequestList` is switched: a newer read cancels an older one).
 *
 * A plain press on a row opens the Pull request panel on it beside the list (`IslandEvents.OpenPanel`, `beside`); a
 * middle or modifier click opens the forge's page in a new tab.
 *
 * It is a full view, so it shows in the main area only: mounted in a sidebar (a left rail tab an older PR Cockpit put
 * there, which the layout keeps), it asks the page to move it to the main area (`page.panel.open` with `to: 'main'`,
 * through `IslandEvents.RunCommand`), which moves this one instance and leaves the sidebar's rail without it.
 *
 * The list reads again every 5 minutes while the page shows, on a window focus or a remount once it is 10 seconds old,
 * on every `prCockpit.pullRequests.refetchSignals` signal, and on Refresh (`prCockpit.pullRequests.invalidate`, then a
 * read).
 */

/** Reads the panel's params, as the layout hands them over to this instance. */
export class ReadPanelParams extends Command.Service<ReadPanelParams>()('pr-cockpit/ReadPanelParams', {
  args: {},
  success: PullRequestListPanelMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const params = yield* IslandParams
      return () => Effect.succeed(PullRequestListPanelMessage.CompletedReadPanelParams({ params }))
    }),
  )
}

/** The Refresh button: forgets the server's shared answers (`prCockpit.pullRequests.invalidate`); the list is read again after. */
export class RefreshPullRequestList extends Command.Service<RefreshPullRequestList>()('pr-cockpit/RefreshPullRequestList', {
  args: {},
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return () =>
        client.invoke(prCockpitPullRequestsInvalidate, {}).pipe(
          Effect.match({
            onSuccess: () => PullRequestListPanelMessage.SucceededRefreshPullRequestList(),
            onFailure: error => PullRequestListPanelMessage.FailedRefreshPullRequestList({ message: explainError(error).text }),
          }),
        )
    }),
  )
}

/** How long a typed search holds still before the list is read for it. */
const SEARCH_SETTLE_MILLIS = 250

/** How old the list may be, in milliseconds, before a window focus or a remount reads it again. */
const STALE_AFTER_MILLIS = 10_000

/** How often the list is read again while the page shows. */
const READ_AGAIN_EVERY_MILLIS = 5 * 60_000

/**
 * Reads the first page of the list for `args`, after `delayMillis` (a typed search settling), and keeps it in the memo.
 * Switched: a newer read cancels an older one, so the list shows the answer for the latest args.
 */
export class ReadPullRequestList extends Command.Service<ReadPullRequestList>()('pr-cockpit/ReadPullRequestList', {
  args: { args: ListPullRequestsArgs, delayMillis: Schema.Int },
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ args, delayMillis }) =>
        Effect.sleep(Duration.millis(delayMillis)).pipe(
          Effect.andThen(readPullRequestListPage(args, Option.none())),
          Effect.tap(page => Effect.sync(() => keepPullRequestListPage(args, page))),
          Effect.match({
            onSuccess: page => PullRequestListPanelMessage.SucceededReadPullRequestList({ args, page }),
            onFailure: failure => PullRequestListPanelMessage.FailedReadPullRequestList({ args, failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/** Reads the page of the list for `args` after `cursor`: "Load more". */
export class ReadMorePullRequests extends Command.Service<ReadMorePullRequests>()('pr-cockpit/ReadMorePullRequests', {
  args: { args: ListPullRequestsArgs, cursor: Schema.Record(Schema.String, Schema.String) },
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ args, cursor }) =>
        readPullRequestListPage(args, Option.some(cursor)).pipe(
          Effect.match({
            onSuccess: page => PullRequestListPanelMessage.SucceededReadMorePullRequests({ args, page }),
            onFailure: failure => PullRequestListPanelMessage.FailedReadMorePullRequests({ args, failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/** Reads the NOTREcode projects, the project filter's options. */
export class ReadProjects extends Command.Service<ReadProjects>()('pr-cockpit/ReadProjects', {
  args: {},
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return () =>
        readProjects().pipe(
          Effect.match({
            onSuccess: projects => PullRequestListPanelMessage.SucceededReadProjects({ projects }),
            onFailure: failure => PullRequestListPanelMessage.FailedReadProjects({ failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/** What the memo kept for `args` (pull-request-list-memo.ts), and whether it is 10 seconds old, by the `Clock`. */
export class RecallPullRequestList extends Command.Service<RecallPullRequestList>()('pr-cockpit/RecallPullRequestList', {
  args: { args: ListPullRequestsArgs },
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ args }) =>
    Effect.clockWith(clock =>
      Effect.map(clock.currentTimeMillis, now => {
        const recalled = recallPullRequestListPage(args)
        return PullRequestListPanelMessage.CompletedRecallPullRequestList({
          recalled,
          stale:
            recalled === null ||
            pullRequestListArgsKey(recalled.args) !== pullRequestListArgsKey(args) ||
            now - recalled.page.receivedAtMillis >= STALE_AFTER_MILLIS,
        })
      }),
    ),
  )
}

/** Whether the list that arrived at `receivedAtMillis` is 10 seconds old, by the `Clock`. */
export class CheckPullRequestListAge extends Command.Service<CheckPullRequestListAge>()('pr-cockpit/CheckPullRequestListAge', {
  args: { receivedAtMillis: Schema.Int },
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ receivedAtMillis }) =>
    Effect.clockWith(clock =>
      Effect.map(clock.currentTimeMillis, now =>
        PullRequestListPanelMessage.CompletedCheckPullRequestListAge({ stale: now - receivedAtMillis >= STALE_AFTER_MILLIS }),
      ),
    ),
  )
}

/** Notes the control to focus once the body mounts again on the params about to be sent. */
export class RememberFocusForRemount extends Command.Service<RememberFocusForRemount>()('pr-cockpit/RememberFocusForRemount', {
  args: { focus: PanelFocusTarget },
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ focus }) =>
    Effect.sync(() => {
      rememberFocusAfterRemount(focus)
      return PullRequestListPanelMessage.CompletedRememberFocusForRemount()
    }),
  )
}

/** Every refetch signal the server sends while the panel is mounted; a stream that fails ends quietly. */
const refetchSignals = Stream.unwrap(
  Effect.gen(function* () {
    const client = yield* KernelClient
    return client.stream(prCockpitPullRequestsRefetchSignals, {})
  }),
).pipe(
  Stream.map(() => PullRequestListPanelMessage.SignalledRefetch()),
  Stream.catchCause(() => Stream.empty),
)

export const PullRequestListPanelModel = Schema.Struct({
  /** The params are read from the layout: until then nothing is asked for. */
  restored: Schema.Boolean,
  /** The filters, sort and search the list shows. */
  params: PullRequestListParams,
  /** The params as the layout holds them: what a reload would open on. */
  persisted: PullRequestListParams,
  /** The panel's own Refresh is running. */
  refreshing: Schema.Boolean,
  /** Why the last Refresh could not reach the server, until the next one. */
  refreshFailure: Schema.NullOr(Schema.String),
  /** The pages of the list read for the current args, or for earlier args while those are read. */
  list: RemoteAnswer(PullRequestListPages, PullRequestListUnreadable),
  /** How reading the next page stands. */
  more: PullRequestListMoreState,
  /** The NOTREcode projects, the project filter's options; none until read, or when they cannot be. */
  projects: Schema.Array(ProjectRef),
})
export type PullRequestListPanelModel = typeof PullRequestListPanelModel.Type

const PullRequestListPanelDef = Html.component({
  name: 'PullRequestListPanel',
  model: PullRequestListPanelModel,
  message: PullRequestListPanelMessage,
  events: IslandEvents,
})

/** The params are read: the memo draws what it kept for them, and the projects are read. */
const readParamsCompleted = PullRequestListPanelDef.update('CompletedReadPanelParams', ($, { params }) => {
  const read = readPullRequestListParams(params)
  return $.evolve({ restored: true, params: read, persisted: read, list: readingAnswer }).run(
    RecallPullRequestList.make({ args: pullRequestListArgsOf(read) }),
    ReadProjects.make(),
  )
})

/** What every update function of the panel is given. */
type PullRequestListPanelUpdate = Parameters<typeof readParamsCompleted>[0]

/** Reads the first page of the list for `params`, after `delayMillis`; "Load more" starts over. */
const readListFor = ($: PullRequestListPanelUpdate, params: PullRequestListParams, delayMillis: number) =>
  $.evolve({ params, list: readingAnswer, more: { _tag: 'Idle' } }).run(ReadPullRequestList.make({ args: pullRequestListArgsOf(params), delayMillis }))

/** Reads the first page of the list for the current params again, at once. */
const readList = ($: PullRequestListPanelUpdate) => readListFor($, $.model.params, 0)

/** The memo answered: what it kept shows now (quieter when it is another args' list), and a stale one is read again. */
const recallCompleted = PullRequestListPanelDef.update('CompletedRecallPullRequestList', ($, { recalled, stale }) => {
  if (recalled === null) {
    return readList($)
  }
  const shown = $.evolve({ list: { _tag: 'Success', value: { args: recalled.args, pages: [recalled.page] }, waiting: stale } })
  return stale ? shown.run(ReadPullRequestList.make({ args: pullRequestListArgsOf($.model.params), delayMillis: 0 })) : shown
})

/** Whether `args` are the list's current args: an answer for args since left is dropped. */
const forCurrentArgs = ($: PullRequestListPanelUpdate, args: ListPullRequestsArgs) =>
  pullRequestListArgsKey(args) === pullRequestListArgsKey(pullRequestListArgsOf($.model.params))

const readListSucceeded = PullRequestListPanelDef.update('SucceededReadPullRequestList', ($, { args, page }) =>
  forCurrentArgs($, args) ? $.evolve({ list: answeredWith({ args, pages: [page] }), more: { _tag: 'Idle' } }) : $.model,
)

const readListFailed = PullRequestListPanelDef.update('FailedReadPullRequestList', ($, { args, failure }) =>
  forCurrentArgs($, args) ? $.evolve({ list: answer => failedWith(answer, failure) }) : $.model,
)

/** "Load more": the page after the last one held for the current args, once at a time. */
const clickedLoadMore = PullRequestListPanelDef.update('ClickedLoadMore', $ => {
  const held = $.model.list._tag === 'Success' ? $.model.list.value : null
  const last = held?.pages.at(-1)
  const cursor = last === undefined ? Option.none() : nextPullRequestListCursorOf(last)
  return held === null || $.model.more._tag === 'Loading' || !forCurrentArgs($, held.args) || Option.isNone(cursor)
    ? $.model
    : $.evolve({ more: { _tag: 'Loading' } }).run(ReadMorePullRequests.make({ args: held.args, cursor: cursor.value }))
})

const readMoreSucceeded = PullRequestListPanelDef.update('SucceededReadMorePullRequests', ($, { args, page }) => {
  const held = latestValueOf($.model.list)
  return held === null || !forCurrentArgs($, args) || pullRequestListArgsKey(held.args) !== pullRequestListArgsKey(args)
    ? $.model
    : $.evolve({ list: answeredWith({ args, pages: [...held.pages, page] }), more: { _tag: 'Idle' } })
})

const readMoreFailed = PullRequestListPanelDef.update('FailedReadMorePullRequests', ($, { args, failure }) =>
  forCurrentArgs($, args) ? $.evolve({ more: { _tag: 'Failed', failure } }) : $.model,
)

/** The focus is noted: the params the list shows now go to the layout, which mounts the body again on them. */
const rememberFocusCompleted = PullRequestListPanelDef.update('CompletedRememberFocusForRemount', $ =>
  samePullRequestListParams($.model.params, $.model.persisted)
    ? $.model
    : $.evolve({ persisted: $.model.params }).emit(IslandEvents.ParamsChanged({ params: writePullRequestListParams($.model.params) })),
)

/** The window lost focus: a typed search the layout lacks is kept now, while the remount is out of sight. */
const windowBlurred = PullRequestListPanelDef.update('BlurredWindow', $ =>
  !$.model.restored || samePullRequestListParams($.model.params, $.model.persisted)
    ? $.model
    : $.evolve({ persisted: $.model.params }).emit(IslandEvents.ParamsChanged({ params: writePullRequestListParams($.model.params) })),
)

const refreshRequested = PullRequestListPanelDef.update($ =>
  $.model.refreshing ? $.model : $.evolve({ refreshing: true, refreshFailure: null }).run(RefreshPullRequestList.make()),
)

/** The params change to `next`: the list is read for them when its args change (after `delayMillis`), else kept. */
const withParams = ($: PullRequestListPanelUpdate, next: PullRequestListParams, delayMillis: number) =>
  pullRequestListArgsKey(pullRequestListArgsOf(next)) === pullRequestListArgsKey(pullRequestListArgsOf($.model.params))
    ? $.evolve({ params: next })
    : readListFor($, next, delayMillis)

/** A filter, the sort or the search changed: the list follows at once, then the layout keeps it, handing the focus over. */
const changedParams = ($: PullRequestListPanelUpdate, next: PullRequestListParams, focus: PanelFocusTarget) =>
  samePullRequestListParams(next, $.model.params) ? $.model : withParams($, next, 0).run(RememberFocusForRemount.make({ focus }))

/** A window focus reads the list again once it is 10 seconds old; while it is being read, nothing more is asked. */
const windowFocused = PullRequestListPanelDef.update('FocusedWindow', $ => {
  const list = $.model.list
  const received = list._tag === 'Success' && !list.waiting ? Option.fromUndefinedOr(list.value.pages[0]?.receivedAtMillis) : Option.none()
  return Option.match(received, {
    onNone: () => $.model,
    onSome: receivedAtMillis => $.run(CheckPullRequestListAge.make({ receivedAtMillis })),
  })
})

/** Reads the list again unless a Refresh or a read already runs: what the timer and the refetch signals ask for. */
const readListUnlessBusy = ($: PullRequestListPanelUpdate) => ($.model.refreshing || $.model.list.waiting ? $.model : readList($))

const styles = {
  /**
   * The whole pane, rows stretching to its width: the kind brings no column (`pageColumn: false`), so this is the host's
   * page (`panelClasses.page`: its inset, its gaps, its narrow-pane and phone insets) without the 1200 px cap.
   */
  page: css.class({
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: 2.5,
    width: '100%',
    minWidth: 0,
    paddingTop: 2,
    paddingBottom: 3,
    paddingInline: 3,
    color: 'fg',
    paneNarrow: { paddingTop: 1, paddingBottom: 2, paddingInline: 1.5, gap: 2 },
    phone: { paddingTop: 1, paddingBottom: 2, paddingInline: 1.5, gap: 2 },
  }),
}

export const PullRequestListPanelNoDeps = PullRequestListPanelDef.make({
  init: $ =>
    $.set({
      restored: false,
      params: defaultPullRequestListParams,
      persisted: defaultPullRequestListParams,
      refreshing: false,
      refreshFailure: null,
      list: notAskedAnswer,
      more: { _tag: 'Idle' },
      projects: [],
    }).run(ReadPanelParams.make()),
  subscriptions: $ =>
    $.model.restored
      ? [
          Subscription.make('refetch-signals', refetchSignals),
          readAgainEvery('pull-request-list-timer', pullRequestListArgsKey(pullRequestListArgsOf($.model.params)), READ_AGAIN_EVERY_MILLIS, () =>
            PullRequestListPanelMessage.TickedListTimer(),
          ),
          HtmlSubscription.onWindow('focus', () => PullRequestListPanelMessage.FocusedWindow()),
          HtmlSubscription.onWindow('blur', () => PullRequestListPanelMessage.BlurredWindow()),
        ]
      : [],
  update: {
    CompletedReadPanelParams: readParamsCompleted,
    ClickedStateFilter: ($, { state }) => changedParams($, { ...$.model.params, state }, 'state'),
    ClickedInvolvementFilter: ($, { involvement }) => changedParams($, { ...$.model.params, involvement }, 'involvement'),
    ChangedProjectFilter: ($, { project }) => changedParams($, { ...$.model.params, project }, 'project'),
    ChangedDraftFilter: ($, { draft }) => changedParams($, { ...$.model.params, draft }, 'draft'),
    ChangedReviewFilter: ($, { review }) => changedParams($, { ...$.model.params, review }, 'review'),
    ChangedChecksFilter: ($, { checks }) => changedParams($, { ...$.model.params, checks }, 'checks'),
    ChangedSort: ($, { sort }) => changedParams($, { ...$.model.params, sort }, 'sort'),
    UpdatedSearch: ($, { search }) => withParams($, { ...$.model.params, search }, SEARCH_SETTLE_MILLIS),
    SubmittedSearch: $ => (samePullRequestListParams($.model.params, $.model.persisted) ? $.model : $.run(RememberFocusForRemount.make({ focus: 'search' }))),
    ClickedClearSearch: $ => changedParams($, { ...$.model.params, search: '' }, 'search'),
    ClickedResetFilters: $ => changedParams($, { ...defaultPullRequestListParams, sort: $.model.params.sort, search: $.model.params.search }, 'state'),
    ClickedRefresh: refreshRequested,
    ClickedRetry: refreshRequested,
    // However the invalidate ended, the list is read again: a refresh that could not reach the server still retries it.
    SucceededRefreshPullRequestList: $ => readList($).evolve({ refreshing: false }),
    FailedRefreshPullRequestList: ($, { message }) => readList($).evolve({ refreshing: false, refreshFailure: message }),
    CompletedRecallPullRequestList: recallCompleted,
    SucceededReadPullRequestList: readListSucceeded,
    FailedReadPullRequestList: readListFailed,
    ClickedLoadMore: clickedLoadMore,
    SucceededReadMorePullRequests: readMoreSucceeded,
    FailedReadMorePullRequests: readMoreFailed,
    SucceededReadProjects: ($, { projects }) => $.evolve({ projects }),
    // The filter then offers the projects the list answer names.
    FailedReadProjects: $ => $.model,
    TickedListTimer: readListUnlessBusy,
    CompletedLocatePanel: ($, { inSidebar }) =>
      inSidebar ? $.emit(IslandEvents.RunCommand({ command: 'panel.open', input: { ...OPEN_PULL_REQUESTS_IN_MAIN } })) : $.model,
    ClickedPullRequest: ($, { pullRequest }) =>
      $.emit(IslandEvents.OpenPanel({ kind: PULL_REQUEST_PANEL_KIND, params: writePullRequestPanelParams(pullRequest), beside: true })),
    SignalledRefetch: readListUnlessBusy,
    FocusedWindow: windowFocused,
    BlurredWindow: windowBlurred,
    CompletedCheckPullRequestListAge: ($, { stale }) => (stale ? readListUnlessBusy($) : $.model),
    CompletedRememberFocusForRemount: rememberFocusCompleted,
  },
  view: (h, model) => {
    const display = displayPullRequestList(model.list, model.more, pullRequestListArgsOf(model.params))
    return h.main
      .class(styles.page)
      .attr('data-pr-cockpit', 'pull-requests')
      .onMount(LocatePanel({}).pipe(Mount.map(({ inSidebar }) => PullRequestListPanelMessage.CompletedLocatePanel({ inSidebar }))))
      .children(
        PanelParts.header(h, {
          title: 'Pull requests',
          ...headerSummaryOf(display, model.params),
          actions: [RefreshButton(h, { refreshing: model.refreshing, onPress: PullRequestListPanelMessage.ClickedRefresh() })],
        }),
        model.restored && PullRequestListToolbar(h, { params: model.params, projects: model.projects }),
        model.refreshFailure !== null && PanelParts.error(h, { message: `Refresh failed: ${model.refreshFailure}` }),
        model.restored ? PullRequestListContent(h, { display, params: model.params }) : LoadingRows(h),
      )
  },
})

/** The panel with the Commands it runs, each reading this instance's own params and the page's connection. */
export const PullRequestListPanel = PullRequestListPanelNoDeps.pipe(
  Component.provide(
    [
      ReadPanelParams.layer,
      RefreshPullRequestList.layer,
      ReadPullRequestList.layer,
      ReadMorePullRequests.layer,
      ReadProjects.layer,
      RecallPullRequestList.layer,
      CheckPullRequestListAge.layer,
      RememberFocusForRemount.layer,
    ],
    { local: true },
  ),
)

export default { component: PullRequestListPanel, events: IslandEvents } satisfies IslandModule
