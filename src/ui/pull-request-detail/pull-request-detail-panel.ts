import { Command, Component, Subscription } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { IslandEvents, IslandParams } from '@notrecode/web-plugin'
import type { IslandModule } from '@notrecode/web-plugin'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { Effect, Option, Schema, Stream } from 'effect'
import { prCockpitPullRequestsRunAction } from '../../../plugin/contracts/pull-request-action-contract.ts'
import { PullRequestLinkedThreadsOutput } from '../../../plugin/contracts/pull-request-linked-threads-contract.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from '../../../plugin/contracts/pull-request-refresh-contracts.ts'
import type { RefetchReason } from '../../../plugin/contracts/pull-request-refresh-contracts.ts'
import { PullRequestAction } from '../../../plugin/domain/pull-request-action.ts'
import { PullRequestTarget, pullRequestTargetKey, samePullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'
import { copyTextToClipboard } from '../components/copy-to-clipboard.ts'
import {
  failedPullRequestAction,
  idlePullRequestActionState,
  MergeDialogState,
  mergeActionOfDialog,
  openedMergeDialog,
  PullRequestActionState,
  settledPullRequestAction,
  startedPullRequestAction,
} from '../pull-request-actions/pull-request-action-state.ts'
import { failingChecksOf, fixChecksPrompt, resolveConflictsPrompt, threadHandoffEvents } from '../pull-request-actions/thread-handoff.ts'
import {
  PullRequestChecksPage,
  pullRequestChecksReadAgainMillis,
  PullRequestChecksUnreadable,
  readPullRequestChecks,
} from '../queries/get-pull-request-checks.ts'
import { PullRequestDetailPage, PullRequestDetailUnreadable, readPullRequestDetail } from '../queries/get-pull-request-detail.ts'
import { PullRequestLinkedThreadsUnreadable, readPullRequestLinkedThreads } from '../queries/list-pull-request-linked-threads.ts'
import { readAgainEvery } from '../queries/read-again-every.ts'
import { answeredWith, failedWith, latestValueOf, notAskedAnswer, readingAnswer, RemoteAnswer } from '../queries/remote-answer.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import {
  detailActionFactsOf,
  displayPullRequestChecks,
  displayPullRequestDetail,
  linkedThreadsOf,
  newestChecksRollupOf,
  PullRequestDetailContent,
  tabTitleOf,
} from './pull-request-detail-view.ts'
import { readPullRequestPanelParams } from './pull-request-panel-params.ts'

/**
 * The Pull request panel (`pr-cockpit.pull-request`): one pull request in full, as a prebuilt Effect UI island, one tab
 * per pull request (its params name it; `pullRequest` is the layout's instance key). It names its tab `#number title`
 * once the pull request is found (`IslandEvents.TitleChanged`).
 *
 * The panel reads the server through Commands into its Model (`detail`, `checks`, `linkedThreads`), not through
 * `@effect/ui`'s `Query`, which the NOTREcode page does not lend a prebuilt island. Freshness: the detail is read again
 * every 10 minutes while the page shows, and on a window focus once it is a minute old; the checks every 45 seconds
 * while one runs or none has reported, every 60 seconds otherwise; all three on a refetch signal about everything or
 * about this pull request, after an action, and on Refresh (`prCockpit.pullRequests.invalidate` for this pull request,
 * then a read). Nothing is read on a timer while the page is hidden.
 *
 * Actions, in place of the status line: Ready for review runs at once; Merge opens a dialog and merges with the chosen
 * method, pinned to the head commit shown when it opened; Fix checks and Resolve conflicts put a prompt into the most
 * recently linked thread's message box (`thread.open`, then `composer.type`) for the person to review and send. How an
 * action ended shows on the pull request.
 */

/** Reads the panel's params, as the layout hands them over to this instance. */
export class ReadPullRequestPanelParams extends Command.Service<ReadPullRequestPanelParams>()('pr-cockpit/ReadPullRequestPanelParams', {
  args: {},
  success: PullRequestDetailPanelMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const params = yield* IslandParams
      return () => Effect.succeed(PullRequestDetailPanelMessage.CompletedReadPullRequestPanelParams({ params }))
    }),
  )
}

/** The Refresh button: forgets the server's shared detail and checks of this pull request; the panel reads them again after. */
export class RefreshPullRequest extends Command.Service<RefreshPullRequest>()('pr-cockpit/RefreshPullRequest', {
  args: { pullRequest: PullRequestTarget },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest }) =>
        client.invoke(prCockpitPullRequestsInvalidate, { pullRequest }).pipe(
          Effect.match({
            onSuccess: () => PullRequestDetailPanelMessage.SucceededRefreshPullRequest(),
            onFailure: error => PullRequestDetailPanelMessage.FailedRefreshPullRequest({ message: explainError(error).text }),
          }),
        )
    }),
  )
}

/** Reads the pull request's detail. Switched: a newer read cancels an older one. */
export class ReadPullRequestDetail extends Command.Service<ReadPullRequestDetail>()('pr-cockpit/ReadPullRequestDetail', {
  args: { pullRequest: PullRequestTarget },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest }) =>
        readPullRequestDetail(pullRequest).pipe(
          Effect.match({
            onSuccess: page => PullRequestDetailPanelMessage.SucceededReadPullRequestDetail({ page }),
            onFailure: failure => PullRequestDetailPanelMessage.FailedReadPullRequestDetail({ failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/** Reads every check on the pull request's head commit. Switched: a newer read cancels an older one. */
export class ReadPullRequestChecks extends Command.Service<ReadPullRequestChecks>()('pr-cockpit/ReadPullRequestChecks', {
  args: { pullRequest: PullRequestTarget },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest }) =>
        readPullRequestChecks(pullRequest).pipe(
          Effect.match({
            onSuccess: page => PullRequestDetailPanelMessage.SucceededReadPullRequestChecks({ page }),
            onFailure: failure => PullRequestDetailPanelMessage.FailedReadPullRequestChecks({ failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/** Reads the threads the pull request is linked to, for Fix checks and Resolve conflicts. Switched. */
export class ReadPullRequestLinkedThreads extends Command.Service<ReadPullRequestLinkedThreads>()('pr-cockpit/ReadPullRequestLinkedThreads', {
  args: { pullRequest: PullRequestTarget },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest }) =>
        readPullRequestLinkedThreads(pullRequest).pipe(
          Effect.match({
            onSuccess: output => PullRequestDetailPanelMessage.SucceededReadPullRequestLinkedThreads({ output }),
            onFailure: failure => PullRequestDetailPanelMessage.FailedReadPullRequestLinkedThreads({ failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/**
 * Runs an action on the pull request (`prCockpit.pullRequests.runAction`: mark ready, merge); the panel reads its
 * detail, checks and linked threads again, whatever it answered. Queued, never switched: an action already sent is not
 * cancelled by another press, which `update` refuses anyway while one runs.
 */
export class RunPullRequestAction extends Command.Service<RunPullRequestAction>()('pr-cockpit/RunPullRequestAction', {
  args: { pullRequest: PullRequestTarget, action: PullRequestAction },
  success: PullRequestDetailPanelMessage,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest, action }) =>
        client.invoke(prCockpitPullRequestsRunAction, { pullRequest, action }).pipe(
          Effect.match({
            onSuccess: output => PullRequestDetailPanelMessage.SucceededRunPullRequestAction({ output }),
            onFailure: error => PullRequestDetailPanelMessage.FailedRunPullRequestAction({ message: explainError(error).text }),
          }),
        )
    }),
  )
}

/** How old the detail may be, in milliseconds, before a window focus reads it again: the server's own sharing time. */
const DETAIL_STALE_AFTER_MILLIS = 60_000

/** How often the detail is read again while the page shows. */
const DETAIL_READ_AGAIN_EVERY_MILLIS = 10 * 60_000

/** Whether the detail that arrived at `receivedAtMillis` is a minute old, by the `Clock`. */
export class CheckPullRequestDetailAge extends Command.Service<CheckPullRequestDetailAge>()('pr-cockpit/CheckPullRequestDetailAge', {
  args: { receivedAtMillis: Schema.Int },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ receivedAtMillis }) =>
    Effect.clockWith(clock =>
      Effect.map(clock.currentTimeMillis, now =>
        PullRequestDetailPanelMessage.CompletedCheckPullRequestDetailAge({ stale: now - receivedAtMillis >= DETAIL_STALE_AFTER_MILLIS }),
      ),
    ),
  )
}

/** Copy link: puts the pull request's address on the clipboard. */
export class CopyPullRequestLink extends Command.Service<CopyPullRequestLink>()('pr-cockpit/CopyPullRequestLink', {
  args: { url: Schema.String },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ url }) =>
    copyTextToClipboard(url).pipe(
      Effect.match({
        onSuccess: () => PullRequestDetailPanelMessage.SucceededCopyPullRequestLink(),
        onFailure: error => PullRequestDetailPanelMessage.FailedCopyPullRequestLink({ message: error.message }),
      }),
    ),
  )
}

/** Every refetch signal the server sends while the panel is mounted; a stream that fails ends quietly. */
const refetchSignals = Stream.unwrap(
  Effect.gen(function* () {
    const client = yield* KernelClient
    return client.stream(prCockpitPullRequestsRefetchSignals, {})
  }),
).pipe(
  Stream.map(signal => PullRequestDetailPanelMessage.SignalledRefetch({ reason: signal.reason, pullRequest: signal.pullRequest ?? null })),
  Stream.catchCause(() => Stream.empty),
)

/**
 * Whether a refetch signal asks this panel to read again: one about everything, or a Refresh of this pull request from
 * elsewhere. A change signal about this pull request came from this panel's own read, and one about another pull
 * request is for the lists.
 */
export const signalConcernsPullRequest = (
  signal: { readonly reason: RefetchReason; readonly pullRequest: PullRequestTarget | null },
  target: PullRequestTarget,
): boolean => signal.pullRequest === null || (signal.reason === 'invalidated' && samePullRequestTarget(signal.pullRequest, target))

/** What the last Copy link did, until the next one. */
const LinkCopy = Schema.Literals(['idle', 'copied', 'failed'])

export const PullRequestDetailPanelModel = Schema.Struct({
  /** The params are read from the layout: until then nothing is asked for. */
  restored: Schema.Boolean,
  /** The pull request the params name; `null` when they name none. */
  target: Schema.NullOr(PullRequestTarget),
  /** The tab title last sent to the layout (`IslandEvents.TitleChanged`). */
  tabTitle: Schema.NullOr(Schema.String),
  /** The panel's own Refresh is running. */
  refreshing: Schema.Boolean,
  /** Why the last Refresh could not reach the server, until the next one. */
  refreshFailure: Schema.NullOr(Schema.String),
  linkCopy: LinkCopy,
  /** The pull request's action: what runs, how the last one ended. */
  action: PullRequestActionState,
  /** The merge dialog, while it is open. */
  mergeDialog: Schema.NullOr(MergeDialogState),
  /** The pull request in full, as last read. */
  detail: RemoteAnswer(PullRequestDetailPage, PullRequestDetailUnreadable),
  /** Every check on its head commit, as last read. */
  checks: RemoteAnswer(PullRequestChecksPage, PullRequestChecksUnreadable),
  /** The threads it is linked to, as last read. */
  linkedThreads: RemoteAnswer(PullRequestLinkedThreadsOutput, PullRequestLinkedThreadsUnreadable),
})
export type PullRequestDetailPanelModel = typeof PullRequestDetailPanelModel.Type

const PullRequestDetailPanelDef = Html.component({
  name: 'PullRequestDetailPanel',
  model: PullRequestDetailPanelModel,
  message: PullRequestDetailPanelMessage,
  events: IslandEvents,
})

const closedMergeDialog = PullRequestDetailPanelDef.update('RequestedCloseMergeDialog', $ => $.evolve({ mergeDialog: null }))

/** What every `update` slice of the panel gets as `$`, for the helpers several slices share. */
type PullRequestDetailPanelUpdate = Parameters<typeof closedMergeDialog>[0]

/** What `readPullRequestAgain` takes: a step of the panel's `update`, or its `$`. */
type PullRequestDetailPanelStep = ReturnType<PullRequestDetailPanelUpdate['evolve']>

/** Reads the pull request's detail, checks and linked threads again, whatever their age; what shows stays meanwhile. */
const readPullRequestAgain = (step: PullRequestDetailPanelStep | PullRequestDetailPanelUpdate, pullRequest: PullRequestTarget) =>
  step
    .evolve({ detail: readingAnswer, checks: readingAnswer, linkedThreads: readingAnswer })
    .run(ReadPullRequestDetail.make({ pullRequest }), ReadPullRequestChecks.make({ pullRequest }), ReadPullRequestLinkedThreads.make({ pullRequest }))

const readParamsCompleted = PullRequestDetailPanelDef.update('CompletedReadPullRequestPanelParams', ($, { params }) => {
  const target = Option.getOrNull(readPullRequestPanelParams(params))
  const restored = $.evolve({ restored: true, target })
  return target === null ? restored : readPullRequestAgain(restored, target)
})

/** The detail is read: a found pull request names its tab `#number title`, once per change of title. */
const detailRead = PullRequestDetailPanelDef.update('SucceededReadPullRequestDetail', ($, { page }) => {
  const read = $.evolve({ detail: answeredWith(page) })
  const tabTitle = tabTitleOf(page)
  return tabTitle === null || tabTitle === $.model.tabTitle ? read : read.evolve({ tabTitle }).emit(IslandEvents.TitleChanged({ title: tabTitle }))
})

const refreshRequested = PullRequestDetailPanelDef.update($ => {
  const { target } = $.model
  return $.model.refreshing || target === null
    ? $.model
    : $.evolve({ refreshing: true, refreshFailure: null }).run(RefreshPullRequest.make({ pullRequest: target }))
})

const signalledRefetch = PullRequestDetailPanelDef.update('SignalledRefetch', ($, signal) => {
  const { target } = $.model
  return $.model.refreshing || target === null || !signalConcernsPullRequest(signal, target) ? $.model : readPullRequestAgain($, target)
})

/** A window focus reads the detail again once it is a minute old; while it is being read, nothing more is asked. */
const windowFocused = PullRequestDetailPanelDef.update('FocusedWindow', $ => {
  const { detail } = $.model
  return detail._tag === 'Success' && !detail.waiting ? $.run(CheckPullRequestDetailAge.make({ receivedAtMillis: detail.value.receivedAtMillis })) : $.model
})

const detailAgeChecked = PullRequestDetailPanelDef.update('CompletedCheckPullRequestDetailAge', ($, { stale }) => {
  const { target } = $.model
  return stale && target !== null ? readPullRequestAgain($, target) : $.model
})

/** The detail's timer: read it again unless a read already runs. */
const detailTimerTicked = PullRequestDetailPanelDef.update('TickedDetailTimer', $ => {
  const { target } = $.model
  return target === null || $.model.detail.waiting ? $.model : $.evolve({ detail: readingAnswer }).run(ReadPullRequestDetail.make({ pullRequest: target }))
})

/** The checks' timer: read them again unless a read already runs. */
const checksTimerTicked = PullRequestDetailPanelDef.update('TickedChecksTimer', $ => {
  const { target } = $.model
  return target === null || $.model.checks.waiting ? $.model : $.evolve({ checks: readingAnswer }).run(ReadPullRequestChecks.make({ pullRequest: target }))
})

/** The found pull request and its actions, as `update` reads them from the Model; `null` before one is found. */
const actionFactsOf = (model: PullRequestDetailPanelModel) => {
  const display = displayPullRequestDetail({ restored: true, hasTarget: true, result: model.detail })
  if (display._tag !== 'Found') {
    return null
  }
  const checks = displayPullRequestChecks(model.checks)
  const { found } = display
  return { found, checks, facts: detailActionFactsOf(found, newestChecksRollupOf(found.detail, checks), linkedThreadsOf(model.linkedThreads)) }
}

/** Sends an action, unless one runs already: a second press does nothing. */
const sendAction = ($: PullRequestDetailPanelUpdate, action: PullRequestAction) => {
  const { target } = $.model
  return target === null || $.model.action.running !== null
    ? $.model
    : $.evolve({ action: startedPullRequestAction(action) }).run(RunPullRequestAction.make({ pullRequest: target, action }))
}

const clickedReadyForReview = PullRequestDetailPanelDef.update('ClickedReadyForReview', $ => sendAction($, PullRequestAction.cases.ready.make({})))

/** Merge opens the dialog on what the panel shows now: the methods the viewer may use, the repository's default, the head commit. */
const clickedMerge = PullRequestDetailPanelDef.update('ClickedMerge', $ => {
  const read = actionFactsOf($.model)
  const { target } = $.model
  if (read === null || target === null || $.model.action.running !== null || read.facts.control !== 'merge') {
    return $.model
  }
  const { detail } = read.found
  const dialog = openedMergeDialog({
    pullRequest: target,
    number: detail.number,
    title: detail.title,
    baseBranch: detail.baseBranch,
    headBranch: detail.isCrossRepository && detail.headRepositoryOwner !== null ? `${detail.headRepositoryOwner}:${detail.headBranch}` : detail.headBranch,
    headSha: detail.headSha,
    methods: read.facts.permitted.mergeMethods,
    defaultMethod: detail.merge.defaultMergeMethod,
  })
  return dialog === null ? $.model : $.evolve({ mergeDialog: dialog, action: idlePullRequestActionState })
})

const selectedMergeMethod = PullRequestDetailPanelDef.update('SelectedMergeMethod', ($, { method }) => {
  const dialog = $.model.mergeDialog
  return dialog === null || dialog.submitting || !dialog.methods.includes(method) ? $.model : $.evolve({ mergeDialog: { ...dialog, method } })
})

/** Merge in the dialog: the chosen method, pinned to the head commit seen when the dialog opened; once, however often it is pressed. */
const submittedMergeForm = PullRequestDetailPanelDef.update('SubmittedMergeForm', $ => {
  const dialog = $.model.mergeDialog
  const { target } = $.model
  if (dialog === null || target === null || dialog.submitting || $.model.action.running !== null) {
    return $.model
  }
  const action = mergeActionOfDialog(dialog)
  return $.evolve({ mergeDialog: { ...dialog, submitting: true }, action: startedPullRequestAction(action) }).run(
    RunPullRequestAction.make({ pullRequest: target, action }),
  )
})

/** After a Refresh or an action, whatever it answered: the pull request is read again. */
const readAfter = (step: PullRequestDetailPanelStep, target: PullRequestTarget | null) => (target === null ? step : readPullRequestAgain(step, target))

const succeededRunAction = PullRequestDetailPanelDef.update('SucceededRunPullRequestAction', ($, { output }) => {
  const sent = $.model.action.lastAction
  return readAfter(
    sent === null ? $.evolve({}) : $.evolve({ action: settledPullRequestAction($.model.action, sent, output), mergeDialog: null }),
    $.model.target,
  )
})

const clickedRetryAction = PullRequestDetailPanelDef.update('ClickedRetryPullRequestAction', $ => {
  const sent = $.model.action.lastAction
  return sent === null ? $.model : sendAction($, sent)
})

const clickedReviewNewCommits = PullRequestDetailPanelDef.update('ClickedReviewNewCommits', $ => {
  const { target } = $.model
  return target === null ? $.model : readPullRequestAgain($.evolve({ action: idlePullRequestActionState }), target)
})

/** Fix checks and Resolve conflicts: the prompt goes into the most recently linked thread's message box, never sent. */
const handedOff = ($: PullRequestDetailPanelUpdate, kind: 'fix' | 'resolve') => {
  const read = actionFactsOf($.model)
  const handoff = read?.facts.handoff ?? null
  if (read === null || handoff === null || read.facts.control !== kind) {
    return $.model
  }
  const { detail } = read.found
  const pullRequest = { number: detail.number, title: detail.title, url: detail.url, headBranch: detail.headBranch, baseBranch: detail.baseBranch }
  const prompt =
    kind === 'fix'
      ? fixChecksPrompt(pullRequest, read.checks._tag === 'Found' ? failingChecksOf(read.checks.checks.checks) : [])
      : resolveConflictsPrompt(pullRequest)
  return $.evolve({ action: { ...idlePullRequestActionState, outcome: { _tag: 'HandedOff', threadTitle: handoff.title } } }).emit(
    ...threadHandoffEvents({ threadId: handoff.threadId, threadTitle: handoff.title, prompt }),
  )
}

export const PullRequestDetailPanelNoDeps = PullRequestDetailPanelDef.make({
  init: $ =>
    $.set({
      restored: false,
      target: null,
      tabTitle: null,
      refreshing: false,
      refreshFailure: null,
      linkCopy: 'idle',
      action: idlePullRequestActionState,
      mergeDialog: null,
      detail: notAskedAnswer,
      checks: notAskedAnswer,
      linkedThreads: notAskedAnswer,
    }).run(ReadPullRequestPanelParams.make()),
  subscriptions: $ => {
    const { target } = $.model
    if (target === null) {
      return []
    }
    const key = pullRequestTargetKey(target)
    const checksEveryMillis = pullRequestChecksReadAgainMillis(latestValueOf($.model.checks))
    return [
      Subscription.make('refetch-signals', refetchSignals),
      HtmlSubscription.onWindow('focus', () => PullRequestDetailPanelMessage.FocusedWindow()),
      readAgainEvery('pull-request-detail-timer', key, DETAIL_READ_AGAIN_EVERY_MILLIS, () => PullRequestDetailPanelMessage.TickedDetailTimer()),
      readAgainEvery('pull-request-checks-timer', [key, checksEveryMillis], checksEveryMillis, () => PullRequestDetailPanelMessage.TickedChecksTimer()),
    ]
  },
  update: {
    CompletedReadPullRequestPanelParams: readParamsCompleted,
    SucceededReadPullRequestDetail: detailRead,
    FailedReadPullRequestDetail: ($, { failure }) => $.evolve({ detail: answer => failedWith(answer, failure) }),
    SucceededReadPullRequestChecks: ($, { page }) => $.evolve({ checks: answeredWith(page) }),
    FailedReadPullRequestChecks: ($, { failure }) => $.evolve({ checks: answer => failedWith(answer, failure) }),
    SucceededReadPullRequestLinkedThreads: ($, { output }) => $.evolve({ linkedThreads: answeredWith(output) }),
    FailedReadPullRequestLinkedThreads: ($, { failure }) => $.evolve({ linkedThreads: answer => failedWith(answer, failure) }),
    TickedDetailTimer: detailTimerTicked,
    TickedChecksTimer: checksTimerTicked,
    ClickedRefresh: refreshRequested,
    ClickedRetry: refreshRequested,
    // However the invalidate ended, the pull request is read again: a refresh that could not reach the server still retries.
    SucceededRefreshPullRequest: $ => readAfter($.evolve({ refreshing: false }), $.model.target),
    FailedRefreshPullRequest: ($, { message }) => readAfter($.evolve({ refreshing: false, refreshFailure: message }), $.model.target),
    ClickedCopyLink: ($, { url }) => $.evolve({ linkCopy: 'idle' }).run(CopyPullRequestLink.make({ url })),
    SucceededCopyPullRequestLink: $ => $.evolve({ linkCopy: 'copied' }),
    FailedCopyPullRequestLink: $ => $.evolve({ linkCopy: 'failed' }),
    SignalledRefetch: signalledRefetch,
    FocusedWindow: windowFocused,
    CompletedCheckPullRequestDetailAge: detailAgeChecked,
    ClickedReadyForReview: clickedReadyForReview,
    ClickedMerge: clickedMerge,
    RequestedCloseMergeDialog: closedMergeDialog,
    SelectedMergeMethod: selectedMergeMethod,
    SubmittedMergeForm: submittedMergeForm,
    SucceededRunPullRequestAction: succeededRunAction,
    FailedRunPullRequestAction: ($, { message }) =>
      readAfter($.evolve({ action: failedPullRequestAction($.model.action, message), mergeDialog: null }), $.model.target),
    ClickedRetryPullRequestAction: clickedRetryAction,
    ClickedReviewNewCommits: clickedReviewNewCommits,
    ClickedFixChecks: $ => handedOff($, 'fix'),
    ClickedResolveConflicts: $ => handedOff($, 'resolve'),
  },
  view: (h, model) =>
    h.main
      .class(panelClasses.pageLane)
      .attr('data-pr-cockpit', 'pull-request')
      .children(
        PullRequestDetailContent(h, {
          display: displayPullRequestDetail({ restored: model.restored, hasTarget: model.target !== null, result: model.detail }),
          checks: displayPullRequestChecks(model.checks),
          linkedThreads: linkedThreadsOf(model.linkedThreads),
          refreshing: model.refreshing,
          refreshFailure: model.refreshFailure,
          linkCopy: model.linkCopy,
          action: model.action,
          mergeDialog: model.mergeDialog,
        }),
      ),
})

/** The panel with the Commands it runs, each reading this instance's own params and the page's connection. */
export const PullRequestDetailPanel = PullRequestDetailPanelNoDeps.pipe(
  Component.provide(
    [
      ReadPullRequestPanelParams.layer,
      RefreshPullRequest.layer,
      ReadPullRequestDetail.layer,
      ReadPullRequestChecks.layer,
      ReadPullRequestLinkedThreads.layer,
      CheckPullRequestDetailAge.layer,
      CopyPullRequestLink.layer,
      RunPullRequestAction.layer,
    ],
    { local: true },
  ),
)

export default { component: PullRequestDetailPanel, events: IslandEvents } satisfies IslandModule
