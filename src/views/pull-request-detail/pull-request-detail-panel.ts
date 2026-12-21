import { Command, Component, Subscription } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { IslandEvents, IslandParams } from '@notrecode/web-plugin'
import type { IslandModule } from '@notrecode/web-plugin'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { Effect, Option, Schema, Stream } from 'effect'
import { prCockpitPullRequestsRunAction } from '../../contracts/pull-request-action-contract.ts'
import { PullRequestFilesOutput } from '../../contracts/pull-request-files-contract.ts'
import { PullRequestLinkedThreadsOutput } from '../../contracts/pull-request-linked-threads-contract.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from '../../contracts/pull-request-refresh-contracts.ts'
import { prCockpitPullRequestsStartThread } from '../../contracts/pull-request-start-thread-contract.ts'
import type { StartPullRequestThreadOutput } from '../../contracts/pull-request-start-thread-contract.ts'
import type { RefetchReason } from '../../contracts/pull-request-refresh-contracts.ts'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import { headBranchLabelOf } from '../../domain/pull-request-branch-checkout.ts'
import { PullRequestTarget, pullRequestTargetKey, samePullRequestTarget } from '../../domain/pull-request-target.ts'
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
import {
  failingChecksOf,
  fixChecksPrompt,
  resolveConflictsPrompt,
  THREAD_OPEN_PAGE_COMMAND,
  threadHandoffEvents,
} from '../pull-request-actions/thread-handoff.ts'
import {
  PullRequestChecksPage,
  pullRequestChecksReadAgainMillis,
  PullRequestChecksUnreadable,
  readPullRequestChecks,
} from '../queries/get-pull-request-checks.ts'
import { PullRequestDetailPage, PullRequestDetailUnreadable, readPullRequestDetail } from '../queries/get-pull-request-detail.ts'
import { PullRequestFilesUnreadable, readPullRequestFiles } from '../queries/get-pull-request-files.ts'
import { PullRequestLinkedThreadsUnreadable, readPullRequestLinkedThreads } from '../queries/list-pull-request-linked-threads.ts'
import { readAgainEvery } from '../queries/read-again-every.ts'
import { answeredWith, failedWith, latestValueOf, notAskedAnswer, readingAnswer, RemoteAnswer } from '../queries/remote-answer.ts'
import { PullRequestDetailPanelMessage, PullRequestPanelView } from './pull-request-detail-panel-message.ts'
import { highlightToneSources, PullRequestFileTones, ToneSource, toneSourcesOf } from './pull-request-file-tones.ts'
import {
  detailActionFactsOf,
  displayPullRequestChecks,
  displayPullRequestDetail,
  displayPullRequestFiles,
  linkedThreadsOf,
  newestChecksRollupOf,
  PullRequestDetailContent,
  tabTitleOf,
} from './pull-request-detail-view.ts'
import { readPullRequestPanelParams } from './pull-request-panel-params.ts'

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

export class ReadPullRequestFiles extends Command.Service<ReadPullRequestFiles>()('pr-cockpit/ReadPullRequestFiles', {
  args: { pullRequest: PullRequestTarget },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest }) =>
        readPullRequestFiles(pullRequest).pipe(
          Effect.match({
            onSuccess: output => PullRequestDetailPanelMessage.SucceededReadPullRequestFiles({ output }),
            onFailure: failure => PullRequestDetailPanelMessage.FailedReadPullRequestFiles({ failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/**
 * Colours the changed files' diffs with the page's highlighter, off the view: the first call loads shiki and each
 * language's grammar from the page. A file in a language it has no grammar for stays plain.
 */
export class HighlightPullRequestFiles extends Command.Service<HighlightPullRequestFiles>()('pr-cockpit/HighlightPullRequestFiles', {
  args: { sources: Schema.Array(ToneSource) },
  success: PullRequestDetailPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ sources }) =>
    highlightToneSources(sources).pipe(Effect.map(tones => PullRequestDetailPanelMessage.CompletedHighlightPullRequestFiles({ tones }))),
  )
}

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

export class StartPullRequestThread extends Command.Service<StartPullRequestThread>()('pr-cockpit/StartPullRequestThread', {
  args: { pullRequest: PullRequestTarget },
  success: PullRequestDetailPanelMessage,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ pullRequest }) =>
        client.invoke(prCockpitPullRequestsStartThread, { pullRequest }).pipe(
          Effect.match({
            onSuccess: output => PullRequestDetailPanelMessage.SucceededStartPullRequestThread({ output }),
            onFailure: error => PullRequestDetailPanelMessage.FailedStartPullRequestThread({ message: explainError(error).text }),
          }),
        )
    }),
  )
}

const DETAIL_STALE_AFTER_MILLIS = 60_000

const DETAIL_READ_AGAIN_EVERY_MILLIS = 10 * 60_000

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

const refetchSignals = Stream.unwrap(
  Effect.gen(function* () {
    const client = yield* KernelClient
    return client.stream(prCockpitPullRequestsRefetchSignals, {})
  }),
).pipe(
  Stream.map(signal => PullRequestDetailPanelMessage.SignalledRefetch({ reason: signal.reason, pullRequest: signal.pullRequest ?? null })),
  Stream.catchCause(() => Stream.empty),
)

export const signalConcernsPullRequest = (
  signal: { readonly reason: RefetchReason; readonly pullRequest: PullRequestTarget | null },
  target: PullRequestTarget,
): boolean => signal.pullRequest === null || (signal.reason === 'invalidated' && samePullRequestTarget(signal.pullRequest, target))

const LinkCopy = Schema.Literals(['idle', 'copied', 'failed'])

export const ThreadStartState = Schema.Struct({ starting: Schema.Boolean, problem: Schema.NullOr(Schema.String) })
export type ThreadStartState = typeof ThreadStartState.Type

const idleThreadStart: ThreadStartState = { starting: false, problem: null }

export const PullRequestDetailPanelModel = Schema.Struct({
  restored: Schema.Boolean,
  target: Schema.NullOr(PullRequestTarget),
  tabTitle: Schema.NullOr(Schema.String),
  view: PullRequestPanelView,
  fileFolds: Schema.Record(Schema.String, Schema.Boolean),
  fileTones: PullRequestFileTones,
  refreshing: Schema.Boolean,
  refreshFailure: Schema.NullOr(Schema.String),
  linkCopy: LinkCopy,
  action: PullRequestActionState,
  mergeDialog: Schema.NullOr(MergeDialogState),
  threadStart: ThreadStartState,
  detail: RemoteAnswer(PullRequestDetailPage, PullRequestDetailUnreadable),
  checks: RemoteAnswer(PullRequestChecksPage, PullRequestChecksUnreadable),
  files: RemoteAnswer(PullRequestFilesOutput, PullRequestFilesUnreadable),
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

type PullRequestDetailPanelUpdate = Parameters<typeof closedMergeDialog>[0]

type PullRequestDetailPanelStep = ReturnType<PullRequestDetailPanelUpdate['evolve']>

const readFilesAgain = (step: PullRequestDetailPanelStep | PullRequestDetailPanelUpdate, pullRequest: PullRequestTarget) =>
  step.evolve({ files: readingAnswer }).run(ReadPullRequestFiles.make({ pullRequest }))

const readPullRequestAgain = (step: PullRequestDetailPanelStep | PullRequestDetailPanelUpdate, pullRequest: PullRequestTarget) => {
  const reading = step
    .evolve({ detail: readingAnswer, checks: readingAnswer, linkedThreads: readingAnswer })
    .run(ReadPullRequestDetail.make({ pullRequest }), ReadPullRequestChecks.make({ pullRequest }), ReadPullRequestLinkedThreads.make({ pullRequest }))
  return step.model.view === 'files' ? reading.evolve({ files: readingAnswer }).run(ReadPullRequestFiles.make({ pullRequest })) : reading
}

const readParamsCompleted = PullRequestDetailPanelDef.update('CompletedReadPullRequestPanelParams', ($, { params }) => {
  const target = Option.getOrNull(readPullRequestPanelParams(params))
  const restored = $.evolve({ restored: true, target })
  return target === null ? restored : readPullRequestAgain(restored, target)
})

const headShaOf = (page: PullRequestDetailPage | null): string | null => (page?.answer._tag === 'Found' ? page.answer.detail.headSha : null)

const detailRead = PullRequestDetailPanelDef.update('SucceededReadPullRequestDetail', ($, { page }) => {
  const { target } = $.model
  const knownHead = headShaOf(latestValueOf($.model.detail))
  const pushed = knownHead !== null && headShaOf(page) !== null && headShaOf(page) !== knownHead
  const answered = $.evolve({ detail: answeredWith(page) })
  const read = pushed && target !== null && $.model.view === 'files' ? readFilesAgain(answered, target) : answered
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

const windowFocused = PullRequestDetailPanelDef.update('FocusedWindow', $ => {
  const { detail } = $.model
  return detail._tag === 'Success' && !detail.waiting ? $.run(CheckPullRequestDetailAge.make({ receivedAtMillis: detail.value.receivedAtMillis })) : $.model
})

const detailAgeChecked = PullRequestDetailPanelDef.update('CompletedCheckPullRequestDetailAge', ($, { stale }) => {
  const { target } = $.model
  return stale && target !== null ? readPullRequestAgain($, target) : $.model
})

const detailTimerTicked = PullRequestDetailPanelDef.update('TickedDetailTimer', $ => {
  const { target } = $.model
  return target === null || $.model.detail.waiting ? $.model : $.evolve({ detail: readingAnswer }).run(ReadPullRequestDetail.make({ pullRequest: target }))
})

const checksTimerTicked = PullRequestDetailPanelDef.update('TickedChecksTimer', $ => {
  const { target } = $.model
  return target === null || $.model.checks.waiting ? $.model : $.evolve({ checks: readingAnswer }).run(ReadPullRequestChecks.make({ pullRequest: target }))
})

const selectedView = PullRequestDetailPanelDef.update('SelectedView', ($, { view }) => {
  const { target } = $.model
  if (view === $.model.view) {
    return $.model
  }
  const shown = $.evolve({ view })
  return view === 'files' && target !== null ? readFilesAgain(shown, target) : shown
})

const filesRead = PullRequestDetailPanelDef.update('SucceededReadPullRequestFiles', ($, { output }) => {
  const answered = $.evolve({ files: answeredWith(output) })
  const sources = output._tag === 'Found' ? toneSourcesOf(output.files.files) : []
  return sources.length === 0 ? answered : answered.run(HighlightPullRequestFiles.make({ sources }))
})

const toggledAllFiles = PullRequestDetailPanelDef.update('ToggledAllFiles', ($, { open }) => {
  const answer = latestValueOf($.model.files)
  return answer?._tag === 'Found' ? $.evolve({ fileFolds: Object.fromEntries(answer.files.files.map(file => [file.path, open])) }) : $.model
})

const actionFactsOf = (model: PullRequestDetailPanelModel) => {
  const display = displayPullRequestDetail({ restored: true, hasTarget: true, result: model.detail })
  if (display._tag !== 'Found') {
    return null
  }
  const checks = displayPullRequestChecks(model.checks)
  const { found } = display
  return { found, checks, facts: detailActionFactsOf(found, newestChecksRollupOf(found.detail, checks), linkedThreadsOf(model.linkedThreads)) }
}

const sendAction = ($: PullRequestDetailPanelUpdate, action: PullRequestAction) => {
  const { target } = $.model
  return target === null || $.model.action.running !== null
    ? $.model
    : $.evolve({ action: startedPullRequestAction(action) }).run(RunPullRequestAction.make({ pullRequest: target, action }))
}

const clickedReadyForReview = PullRequestDetailPanelDef.update('ClickedReadyForReview', $ => sendAction($, PullRequestAction.cases.ready.make({})))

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
    headBranch: headBranchLabelOf(detail),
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

const clickedStartThread = PullRequestDetailPanelDef.update('ClickedStartThread', $ => {
  const read = actionFactsOf($.model)
  const { target } = $.model
  return read === null || target === null || $.model.threadStart.starting || read.found.detail.state !== 'open'
    ? $.model
    : $.evolve({ threadStart: { starting: true, problem: null } }).run(StartPullRequestThread.make({ pullRequest: target }))
})

const threadStartProblemOf = (output: Exclude<StartPullRequestThreadOutput, { readonly _tag: 'Started' }>): string => {
  switch (output._tag) {
    case 'SignInRequired':
      return `${output.message} ${output.hint}`
    case 'ForgeRequestFailed':
      return `${output.forgeName} could not be read: ${output.message}`
    case 'NoCheckout':
    case 'StartFailed':
    case 'NotFound':
    case 'UnsupportedHost':
      return output.message
  }
}

const succeededStartThread = PullRequestDetailPanelDef.update('SucceededStartPullRequestThread', ($, { output }) => {
  if (output._tag !== 'Started') {
    return $.evolve({ threadStart: { starting: false, problem: threadStartProblemOf(output) } })
  }
  const started = $.evolve({
    threadStart: {
      starting: false,
      problem: output.linkFailure === null ? null : `The thread started, but is not linked to this pull request: ${output.linkFailure}`,
    },
  })
  const { target } = $.model
  const reread = target === null ? started : started.evolve({ linkedThreads: readingAnswer }).run(ReadPullRequestLinkedThreads.make({ pullRequest: target }))
  return reread.emit(IslandEvents.RunCommand({ command: THREAD_OPEN_PAGE_COMMAND, input: { threadId: output.threadId, title: output.title } }))
})

export const PullRequestDetailPanelNoDeps = PullRequestDetailPanelDef.make({
  init: $ =>
    $.set({
      restored: false,
      target: null,
      tabTitle: null,
      view: 'summary',
      fileFolds: {},
      fileTones: {},
      refreshing: false,
      refreshFailure: null,
      linkCopy: 'idle',
      action: idlePullRequestActionState,
      mergeDialog: null,
      threadStart: idleThreadStart,
      detail: notAskedAnswer,
      checks: notAskedAnswer,
      files: notAskedAnswer,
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
    SelectedView: selectedView,
    SucceededReadPullRequestFiles: filesRead,
    CompletedHighlightPullRequestFiles: ($, { tones }) => $.evolve({ fileTones: tones }),
    FailedReadPullRequestFiles: ($, { failure }) => $.evolve({ files: answer => failedWith(answer, failure) }),
    ToggledFile: ($, { path, open }) => $.evolve({ fileFolds: folds => ({ ...folds, [path]: open }) }),
    ToggledAllFiles: toggledAllFiles,
    TickedDetailTimer: detailTimerTicked,
    TickedChecksTimer: checksTimerTicked,
    ClickedRefresh: refreshRequested,
    ClickedRetry: refreshRequested,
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
    ClickedStartThread: clickedStartThread,
    SucceededStartPullRequestThread: succeededStartThread,
    FailedStartPullRequestThread: ($, { message }) => $.evolve({ threadStart: { starting: false, problem: message } }),
  },
  view: (h, model) =>
    h.main
      .class(panelClasses.pageLane)
      .attr('data-pr-cockpit', 'pull-request')
      .children(
        PullRequestDetailContent(h, {
          display: displayPullRequestDetail({ restored: model.restored, hasTarget: model.target !== null, result: model.detail }),
          view: model.view,
          checks: displayPullRequestChecks(model.checks),
          files: displayPullRequestFiles(model.files),
          fileFolds: model.fileFolds,
          fileTones: model.fileTones,
          linkedThreads: linkedThreadsOf(model.linkedThreads),
          refreshing: model.refreshing,
          refreshFailure: model.refreshFailure,
          linkCopy: model.linkCopy,
          action: model.action,
          mergeDialog: model.mergeDialog,
          threadStart: model.threadStart,
        }),
      ),
})

export const PullRequestDetailPanel = PullRequestDetailPanelNoDeps.pipe(
  Component.provide(
    [
      ReadPullRequestPanelParams.layer,
      RefreshPullRequest.layer,
      ReadPullRequestDetail.layer,
      ReadPullRequestChecks.layer,
      ReadPullRequestFiles.layer,
      HighlightPullRequestFiles.layer,
      ReadPullRequestLinkedThreads.layer,
      CheckPullRequestDetailAge.layer,
      CopyPullRequestLink.layer,
      RunPullRequestAction.layer,
      StartPullRequestThread.layer,
    ],
    { local: true },
  ),
)

export default { component: PullRequestDetailPanel, events: IslandEvents } satisfies IslandModule
