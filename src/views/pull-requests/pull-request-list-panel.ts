import { Command, Component, Mount, Subscription } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { IslandEvents, IslandParams } from '@notrecode/web-plugin'
import type { IslandModule } from '@notrecode/web-plugin'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { PanelParts } from '@notrecode/web-plugin/panel'
import { Duration, Effect, Option, Schema, Stream } from 'effect'
import { OPEN_PULL_REQUESTS_IN_MAIN, PULL_REQUEST_PANEL_KIND } from '../../contracts/pr-cockpit-panels.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from '../../contracts/pull-request-refresh-contracts.ts'
import { ProjectRef } from '../../domain/forge-repository.ts'
import { RefreshButton } from '../components/refresh-button.ts'
import { css } from '../design/css.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import type { PullRequestFilterOptionKind } from '../../domain/pull-request-filter-options.ts'
import { FilterOptionsArgs, readFilterOptions } from '../queries/list-filter-options.ts'
import { ProjectListUnreadable, readProjects } from '../queries/list-projects.ts'
import {
  nextPullRequestListCursorOf,
  pullRequestListItemsOf,
  PullRequestListPages,
  PullRequestListUnreadable,
  readPullRequestListPage,
} from '../queries/list-pull-requests.ts'
import { readAgainEvery } from '../queries/read-again-every.ts'
import { answeredWith, failedWith, latestValueOf, notAskedAnswer, readingAnswer, RemoteAnswer } from '../queries/remote-answer.ts'
import { PanelFocusTarget, rememberFocusAfterRemount } from './focus-after-remount.ts'
import { FilterPickerDialog } from './filter-picker-dialog.ts'
import { FilterPickerState, toggleLabel, toggleProject } from './filter-picker-state.ts'
import type { ForgeOptionsPicker } from './filter-picker-state.ts'
import { LocatePanel } from './locate-panel.ts'
import { keepPullRequestListPage, recallPullRequestListPage } from './pull-request-list-memo.ts'
import { PullRequestListPanelMessage } from './pull-request-list-panel-message.ts'
import {
  defaultPullRequestListParams,
  labelsOfParams,
  ListPullRequestsArgs,
  projectsOfParams,
  PullRequestListParams,
  pullRequestListArgsKey,
  pullRequestListArgsOf,
  readPullRequestListParams,
  samePullRequestListParams,
  writeLabelsParam,
  writeProjectsParam,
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

const SEARCH_SETTLE_MILLIS = 250

const STALE_AFTER_MILLIS = 10_000

const READ_AGAIN_EVERY_MILLIS = 5 * 60_000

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

/** Read while a picker is open, and only then: the loaded pull requests offer their own choices at once. */
export class ReadFilterOptions extends Command.Service<ReadFilterOptions>()('pr-cockpit/ReadFilterOptions', {
  args: { args: FilterOptionsArgs, delayMillis: Schema.Int },
  success: PullRequestListPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ args, delayMillis }) =>
        Effect.sleep(Duration.millis(delayMillis)).pipe(
          Effect.andThen(readFilterOptions(args)),
          Effect.match({
            onSuccess: found => PullRequestListPanelMessage.SucceededReadFilterOptions({ found }),
            onFailure: failure => PullRequestListPanelMessage.FailedReadFilterOptions({ args, failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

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
  restored: Schema.Boolean,
  params: PullRequestListParams,
  persisted: PullRequestListParams,
  refreshing: Schema.Boolean,
  refreshFailure: Schema.NullOr(Schema.String),
  list: RemoteAnswer(PullRequestListPages, PullRequestListUnreadable),
  more: PullRequestListMoreState,
  projects: RemoteAnswer(Schema.Array(ProjectRef), ProjectListUnreadable),
  filterPicker: Schema.NullOr(FilterPickerState),
})
export type PullRequestListPanelModel = typeof PullRequestListPanelModel.Type

const PullRequestListPanelDef = Html.component({
  name: 'PullRequestListPanel',
  model: PullRequestListPanelModel,
  message: PullRequestListPanelMessage,
  events: IslandEvents,
})

const readParamsCompleted = PullRequestListPanelDef.update('CompletedReadPanelParams', ($, { params }) => {
  const read = readPullRequestListParams(params)
  return $.evolve({ restored: true, params: read, persisted: read, list: readingAnswer, projects: readingAnswer }).run(
    RecallPullRequestList.make({ args: pullRequestListArgsOf(read) }),
    ReadProjects.make(),
  )
})

type PullRequestListPanelUpdate = Parameters<typeof readParamsCompleted>[0]

const readListFor = ($: PullRequestListPanelUpdate, params: PullRequestListParams, delayMillis: number) =>
  $.evolve({ params, list: readingAnswer, more: { _tag: 'Idle' } }).run(ReadPullRequestList.make({ args: pullRequestListArgsOf(params), delayMillis }))

const readList = ($: PullRequestListPanelUpdate) => readListFor($, $.model.params, 0)

const recallCompleted = PullRequestListPanelDef.update('CompletedRecallPullRequestList', ($, { recalled, stale }) => {
  // The filters changed before the memo answered, and their own list is already here.
  if (!$.model.list.waiting) {
    return $.model
  }
  if (recalled === null) {
    return readList($)
  }
  const shown = $.evolve({ list: { _tag: 'Success', value: { args: recalled.args, pages: [recalled.page] }, waiting: stale } })
  return stale ? shown.run(ReadPullRequestList.make({ args: pullRequestListArgsOf($.model.params), delayMillis: 0 })) : shown
})

const forCurrentArgs = ($: PullRequestListPanelUpdate, args: ListPullRequestsArgs) =>
  pullRequestListArgsKey(args) === pullRequestListArgsKey(pullRequestListArgsOf($.model.params))

const readListSucceeded = PullRequestListPanelDef.update('SucceededReadPullRequestList', ($, { args, page }) =>
  forCurrentArgs($, args) ? $.evolve({ list: answeredWith({ args, pages: [page] }), more: { _tag: 'Idle' } }) : $.model,
)

const readListFailed = PullRequestListPanelDef.update('FailedReadPullRequestList', ($, { args, failure }) =>
  forCurrentArgs($, args) ? $.evolve({ list: answer => failedWith(answer, failure) }) : $.model,
)

const clickedLoadMore = PullRequestListPanelDef.update('ClickedLoadMore', $ => {
  const held = latestValueOf($.model.list)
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

const rememberFocusCompleted = PullRequestListPanelDef.update('CompletedRememberFocusForRemount', $ =>
  samePullRequestListParams($.model.params, $.model.persisted)
    ? $.model
    : $.evolve({ persisted: $.model.params }).emit(IslandEvents.ParamsChanged({ params: writePullRequestListParams($.model.params) })),
)

// New params mount the body again, which would close an open picker and lose its ticks.
const windowBlurred = PullRequestListPanelDef.update('BlurredWindow', $ =>
  !$.model.restored || $.model.filterPicker !== null || samePullRequestListParams($.model.params, $.model.persisted)
    ? $.model
    : $.evolve({ persisted: $.model.params }).emit(IslandEvents.ParamsChanged({ params: writePullRequestListParams($.model.params) })),
)

const refreshRequested = PullRequestListPanelDef.update($ =>
  $.model.refreshing ? $.model : $.evolve({ refreshing: true, refreshFailure: null }).run(RefreshPullRequestList.make()),
)

const withParams = ($: PullRequestListPanelUpdate, next: PullRequestListParams, delayMillis: number) =>
  pullRequestListArgsKey(pullRequestListArgsOf(next)) === pullRequestListArgsKey(pullRequestListArgsOf($.model.params))
    ? $.evolve({ params: next })
    : readListFor($, next, delayMillis)

const changedParams = ($: PullRequestListPanelUpdate, next: PullRequestListParams, focus: PanelFocusTarget) =>
  samePullRequestListParams(next, $.model.params) ? $.model : withParams($, next, 0).run(RememberFocusForRemount.make({ focus }))

const filterOptionsArgsOf = (params: PullRequestListParams, kind: PullRequestFilterOptionKind, search: string): FilterOptionsArgs => ({
  kind,
  search: search.trim().toLowerCase(),
  ...(params.projects === '' ? null : { projects: projectsOfParams(params) }),
})

const openedFilterPicker = PullRequestListPanelDef.update('OpenedFilterPicker', ($, { kind }) =>
  kind === 'projects'
    ? $.evolve({ filterPicker: { kind, search: '', ticked: projectsOfParams($.model.params) }, projects: readingAnswer }).run(ReadProjects.make())
    : $.evolve({ filterPicker: { kind, search: '', ticked: labelsOfParams($.model.params), options: readingAnswer(notAskedAnswer) } }).run(
        ReadFilterOptions.make({ args: filterOptionsArgsOf($.model.params, kind, ''), delayMillis: 0 }),
      ),
)

const typedFilterPickerSearch = PullRequestListPanelDef.update('TypedFilterPickerSearch', ($, { search }) => {
  const picker = $.model.filterPicker
  if (picker === null) {
    return $.model
  }
  return picker.kind === 'projects'
    ? $.evolve({ filterPicker: { ...picker, search } })
    : $.evolve({ filterPicker: { ...picker, search, options: readingAnswer(picker.options) } }).run(
        ReadFilterOptions.make({ args: filterOptionsArgsOf($.model.params, picker.kind, search), delayMillis: SEARCH_SETTLE_MILLIS }),
      )
})

/** The open picker, when it still waits for this answer. */
const pickerAwaiting = ($: PullRequestListPanelUpdate, args: FilterOptionsArgs): ForgeOptionsPicker | null => {
  const picker = $.model.filterPicker
  return picker !== null && picker.kind !== 'projects' && picker.kind === args.kind && picker.search.trim().toLowerCase() === args.search ? picker : null
}

const readFilterOptionsSucceeded = PullRequestListPanelDef.update('SucceededReadFilterOptions', ($, { found }) => {
  const picker = pickerAwaiting($, found.args)
  return picker === null ? $.model : $.evolve({ filterPicker: { ...picker, options: answeredWith(found) } })
})

const readFilterOptionsFailed = PullRequestListPanelDef.update('FailedReadFilterOptions', ($, { args, failure }) => {
  const picker = pickerAwaiting($, args)
  return picker === null ? $.model : $.evolve({ filterPicker: { ...picker, options: failedWith(picker.options, failure) } })
})

const withTicked = ($: PullRequestListPanelUpdate, change: (ticked: FilterPickerState['ticked']) => FilterPickerState['ticked']) => {
  const picker = $.model.filterPicker
  return picker === null ? $.model : $.evolve({ filterPicker: { ...picker, ticked: change(picker.ticked) } })
}

const appliedPicked = ($: PullRequestListPanelUpdate, next: PullRequestListParams, focus: PanelFocusTarget) =>
  samePullRequestListParams(next, $.model.params)
    ? $.evolve({ filterPicker: null })
    : withParams($, next, 0).evolve({ filterPicker: null }).run(RememberFocusForRemount.make({ focus }))

const clickedApplyTicks = PullRequestListPanelDef.update('ClickedApplyTicks', $ => {
  const { filterPicker: picker, params } = $.model
  if (picker === null) {
    return $.model
  }
  return picker.kind === 'projects'
    ? appliedPicked($, { ...params, projects: writeProjectsParam(picker.ticked) }, 'projects')
    : appliedPicked($, { ...params, labels: writeLabelsParam(picker.ticked) }, 'labels')
})

const windowFocused = PullRequestListPanelDef.update('FocusedWindow', $ => {
  const list = $.model.list
  const received = list._tag === 'Success' && !list.waiting ? Option.fromUndefinedOr(list.value.pages[0]?.receivedAtMillis) : Option.none()
  return Option.match(received, {
    onNone: () => $.model,
    onSome: receivedAtMillis => $.run(CheckPullRequestListAge.make({ receivedAtMillis })),
  })
})

const readListUnlessBusy = ($: PullRequestListPanelUpdate) => ($.model.refreshing || $.model.list.waiting ? $.model : readList($))

const styles = {
  /** The host's page (`panelClasses.page`) caps its width at 1200 px. */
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
      projects: notAskedAnswer,
      filterPicker: null,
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
    ChangedDraftFilter: ($, { draft }) => changedParams($, { ...$.model.params, draft }, 'draft'),
    ChangedReviewFilter: ($, { review }) => changedParams($, { ...$.model.params, review }, 'review'),
    ChangedChecksFilter: ($, { checks }) => changedParams($, { ...$.model.params, checks }, 'checks'),
    OpenedFilterPicker: openedFilterPicker,
    TypedFilterPickerSearch: typedFilterPickerSearch,
    PickedAuthor: ($, { author }) => appliedPicked($, { ...$.model.params, author }, 'author'),
    ToggledLabel: ($, { name }) => withTicked($, ticked => toggleLabel(ticked, name)),
    ToggledProject: ($, { path }) => withTicked($, ticked => toggleProject(ticked, path)),
    ClickedClearTicks: $ => withTicked($, () => []),
    ClickedApplyTicks: clickedApplyTicks,
    ClosedFilterPicker: $ => $.evolve({ filterPicker: null }),
    SucceededReadFilterOptions: readFilterOptionsSucceeded,
    FailedReadFilterOptions: readFilterOptionsFailed,
    ChangedSort: ($, { sort }) => changedParams($, { ...$.model.params, sort }, 'sort'),
    UpdatedSearch: ($, { search }) => withParams($, { ...$.model.params, search }, SEARCH_SETTLE_MILLIS),
    SubmittedSearch: $ => (samePullRequestListParams($.model.params, $.model.persisted) ? $.model : $.run(RememberFocusForRemount.make({ focus: 'search' }))),
    ClickedClearSearch: $ => changedParams($, { ...$.model.params, search: '' }, 'search'),
    ClickedResetFilters: $ => changedParams($, { ...defaultPullRequestListParams, sort: $.model.params.sort, search: $.model.params.search }, 'state'),
    ClickedShowEveryProject: $ => changedParams($, { ...$.model.params, projects: '' }, 'projects'),
    ClickedRefresh: refreshRequested,
    ClickedRetry: refreshRequested,
    SucceededRefreshPullRequestList: $ => readList($).evolve({ refreshing: false }),
    FailedRefreshPullRequestList: ($, { message }) => readList($).evolve({ refreshing: false, refreshFailure: message }),
    CompletedRecallPullRequestList: recallCompleted,
    SucceededReadPullRequestList: readListSucceeded,
    FailedReadPullRequestList: readListFailed,
    ClickedLoadMore: clickedLoadMore,
    SucceededReadMorePullRequests: readMoreSucceeded,
    FailedReadMorePullRequests: readMoreFailed,
    SucceededReadProjects: ($, { projects }) => $.evolve({ projects: answeredWith(projects) }),
    FailedReadProjects: ($, { failure }) => $.evolve({ projects: answer => failedWith(answer, failure) }),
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
    const display = displayPullRequestList(model.refreshing ? readingAnswer(model.list) : model.list, model.more, pullRequestListArgsOf(model.params))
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
        model.restored && PullRequestListToolbar(h, { params: model.params, knownProjects: latestValueOf(model.projects) ?? [] }),
        model.refreshFailure !== null && PanelParts.error(h, { message: `Refresh failed: ${model.refreshFailure}` }),
        model.restored ? PullRequestListContent(h, { display, params: model.params }) : LoadingRows(h),
        model.filterPicker !== null &&
          FilterPickerDialog(h, {
            picker: model.filterPicker,
            loaded: pullRequestListItemsOf(latestValueOf(model.list)?.pages ?? []),
            author: model.params.author,
            labels: labelsOfParams(model.params),
            projects: projectsOfParams(model.params),
            projectList: model.projects,
          }),
      )
  },
})

export const PullRequestListPanel = PullRequestListPanelNoDeps.pipe(
  Component.provide(
    [
      ReadPanelParams.layer,
      RefreshPullRequestList.layer,
      ReadPullRequestList.layer,
      ReadMorePullRequests.layer,
      ReadProjects.layer,
      ReadFilterOptions.layer,
      RecallPullRequestList.layer,
      CheckPullRequestListAge.layer,
      RememberFocusForRemount.layer,
    ],
    { local: true },
  ),
)

export default { component: PullRequestListPanel, events: IslandEvents } satisfies IslandModule
