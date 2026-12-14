import { Command, Component, Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { IslandEvents, IslandParams } from '@notrecode/web-plugin'
import type { IslandModule } from '@notrecode/web-plugin'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { Effect, Option, Schema, Stream } from 'effect'
import { PULL_REQUEST_PANEL_KIND } from '../../../plugin/contracts/pr-cockpit-panels.ts'
import { prCockpitPullRequestsRunAction } from '../../../plugin/contracts/pull-request-action-contract.ts'
import { prCockpitPullRequestsChecks } from '../../../plugin/contracts/pull-request-checks-contract.ts'
import { prCockpitThreadsLinkPullRequest, prCockpitThreadsUnlinkPullRequest } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import type { LinkThreadPullRequestOutput, ThreadPullRequestEntry } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import { PullRequestAction } from '../../../plugin/domain/pull-request-action.ts'
import { parsePullRequestLinkText } from '../../../plugin/domain/pull-request-link-text.ts'
import { PullRequestTarget, pullRequestTargetKey } from '../../../plugin/domain/pull-request-target.ts'
import { ThreadId } from '../../../plugin/domain/thread-pull-request-link.ts'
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
import type { FailingCheckForPrompt } from '../pull-request-actions/thread-handoff.ts'
import { writePullRequestPanelParams } from '../pull-request-detail/pull-request-panel-params.ts'
import { readThreadPullRequests, ThreadPullRequestsPage, ThreadPullRequestsUnreadable } from '../queries/list-thread-pull-requests.ts'
import { readAgainEvery } from '../queries/read-again-every.ts'
import { answeredWith, failedWith, notAskedAnswer, readingAnswer, RemoteAnswer } from '../queries/remote-answer.ts'
import { threadBadgeUpdates } from '../thread-pull-request-badge/thread-pull-request-badges-feed.ts'
import { ThreadPullRequestsPanelMessage } from './thread-pull-requests-panel-message.ts'
import { readThreadPullRequestsPanelParams } from './thread-pull-requests-panel-params.ts'
import { displayThreadPullRequests, rowActionFactsOf, ThreadPullRequestsContent } from './thread-pull-requests-view.ts'

/**
 * The Linked pull requests panel (`pr-cockpit.thread-pull-requests`): the pull requests linked to one NOTREcode thread,
 * as a prebuilt Effect UI island, one tab per thread (`threadId` is its param and instance key), opened from the thread
 * header's launcher icon beside the thread.
 *
 * A row's plain press opens its Pull request panel beside; its actions open it on the forge, copy its link, and unlink
 * it (a link found from the branch is dismissed instead, so the sweep does not find it again). Link pull request opens
 * a dialog that takes a pull request's address or its number. The links are read again on every badge feed change
 * about this thread (which also keeps the server's sweep running while the panel is open), every minute while the page
 * shows, after a link, an unlink or an action, and on Retry. The panel reads the server through Commands into its Model
 * (`links`), not through `@effect/ui`'s `Query`, which the NOTREcode page does not lend a prebuilt island.
 *
 * Each row's action takes the place of its status line: Ready for review runs at once; Merge opens a dialog and merges
 * with the chosen method, pinned to the head commit the row showed when it opened; Fix checks (after reading the failing
 * checks) and Resolve conflicts put a prompt into this thread's message box (`thread.open`, then `composer.type`) for
 * the person to review and send.
 */

/** Reads the panel's params, as the layout hands them over to this instance. */
export class ReadThreadPanelParams extends Command.Service<ReadThreadPanelParams>()('pr-cockpit/ReadThreadPanelParams', {
  args: {},
  success: ThreadPullRequestsPanelMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const params = yield* IslandParams
      return () => Effect.succeed(ThreadPullRequestsPanelMessage.CompletedReadThreadPanelParams({ params }))
    }),
  )
}

/** Link pull request: links what the person typed; the panel reads the thread's links again after. */
export class LinkThreadPullRequest extends Command.Service<LinkThreadPullRequest>()('pr-cockpit/LinkThreadPullRequest', {
  args: { threadId: ThreadId, text: Schema.String },
  success: ThreadPullRequestsPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ threadId, text }) =>
        client.invoke(prCockpitThreadsLinkPullRequest, { threadId, text }).pipe(
          Effect.match({
            onSuccess: outcome => ThreadPullRequestsPanelMessage.SucceededLinkThreadPullRequest({ outcome }),
            onFailure: error =>
              ThreadPullRequestsPanelMessage.FailedLinkThreadPullRequest({
                message: error._tag === 'PrCockpitThreadLinksUnavailable' ? `${error.message}. ${error.hint}` : explainError(error).text,
              }),
          }),
        )
    }),
  )
}

/** Unlink from thread (or Dismiss from thread); the panel reads the thread's links again after. */
export class UnlinkThreadPullRequest extends Command.Service<UnlinkThreadPullRequest>()('pr-cockpit/UnlinkThreadPullRequest', {
  args: { threadId: ThreadId, pullRequest: PullRequestTarget },
  success: ThreadPullRequestsPanelMessage,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ threadId, pullRequest }) =>
        client.invoke(prCockpitThreadsUnlinkPullRequest, { threadId, pullRequest }).pipe(
          Effect.match({
            onSuccess: outcome => ThreadPullRequestsPanelMessage.SucceededUnlinkThreadPullRequest({ outcome }),
            onFailure: error =>
              ThreadPullRequestsPanelMessage.FailedUnlinkThreadPullRequest({
                message: error._tag === 'PrCockpitThreadLinksUnavailable' ? `${error.message}. ${error.hint}` : explainError(error).text,
              }),
          }),
        )
    }),
  )
}

/** Reads the thread's links. Switched: a newer read cancels an older one. */
export class ReadThreadPullRequests extends Command.Service<ReadThreadPullRequests>()('pr-cockpit/ReadThreadPullRequests', {
  args: { threadId: ThreadId },
  success: ThreadPullRequestsPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ threadId }) =>
        readThreadPullRequests(threadId).pipe(
          Effect.match({
            onSuccess: page => ThreadPullRequestsPanelMessage.SucceededReadThreadPullRequests({ page }),
            onFailure: failure => ThreadPullRequestsPanelMessage.FailedReadThreadPullRequests({ failure }),
          }),
          Effect.provideService(KernelClient, client),
        )
    }),
  )
}

/** How often the links are read again while the page shows (a local read: no forge call). */
const LINKS_READ_AGAIN_EVERY_MILLIS = 60_000

/**
 * Runs an action on a row's pull request (`prCockpit.pullRequests.runAction`: mark ready, merge); the panel reads the
 * thread's links again after, whatever it answered (the server has read their snapshots again by then). Queued.
 */
export class RunThreadPullRequestAction extends Command.Service<RunThreadPullRequestAction>()('pr-cockpit/RunThreadPullRequestAction', {
  args: { threadId: ThreadId, key: Schema.String, pullRequest: PullRequestTarget, action: PullRequestAction },
  success: ThreadPullRequestsPanelMessage,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ key, pullRequest, action }) =>
        client.invoke(prCockpitPullRequestsRunAction, { pullRequest, action }).pipe(
          Effect.match({
            onSuccess: output => ThreadPullRequestsPanelMessage.SucceededRunThreadPullRequestAction({ key, output }),
            onFailure: error => ThreadPullRequestsPanelMessage.FailedRunThreadPullRequestAction({ key, message: explainError(error).text }),
          }),
        )
    }),
  )
}

/** Reads a row's failing checks (`prCockpit.pullRequests.checks`), for the Fix checks prompt to list. */
export class ReadFailingChecks extends Command.Service<ReadFailingChecks>()('pr-cockpit/ReadFailingChecks', {
  args: { key: Schema.String, pullRequest: PullRequestTarget },
  success: ThreadPullRequestsPanelMessage,
  mode: 'queue',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* KernelClient
      return ({ key, pullRequest }) =>
        client.invoke(prCockpitPullRequestsChecks, pullRequest).pipe(
          Effect.match({
            onSuccess: answer =>
              answer._tag === 'Found'
                ? ThreadPullRequestsPanelMessage.SucceededReadFailingChecks({ key, failingChecks: failingChecksOf(answer.checks.checks) })
                : ThreadPullRequestsPanelMessage.FailedReadFailingChecks({ key, message: answer.message }),
            onFailure: error => ThreadPullRequestsPanelMessage.FailedReadFailingChecks({ key, message: explainError(error).text }),
          }),
        )
    }),
  )
}

/** Copy link: puts a linked pull request's address on the clipboard. */
export class CopyThreadPullRequestLink extends Command.Service<CopyThreadPullRequestLink>()('pr-cockpit/CopyThreadPullRequestLink', {
  args: { key: Schema.String, url: Schema.String },
  success: ThreadPullRequestsPanelMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(({ key, url }) =>
    copyTextToClipboard(url).pipe(
      Effect.match({
        onSuccess: () => ThreadPullRequestsPanelMessage.SucceededCopyThreadPullRequestLink({ key }),
        onFailure: error => ThreadPullRequestsPanelMessage.FailedCopyThreadPullRequestLink({ message: error.message }),
      }),
    ),
  )
}

/** Every badge feed change about this thread, the snapshot's word included: each one reads the links again. */
const threadLinksChanges = (threadId: string) =>
  threadBadgeUpdates(threadId).pipe(
    Stream.map(() => ThreadPullRequestsPanelMessage.ChangedThreadPullRequests()),
    Stream.catchCause(() => Stream.empty),
  )

/** What a refused link says under the dialog's field; `null` once it linked. */
export const linkRefusalOf = (outcome: LinkThreadPullRequestOutput): string | null => {
  switch (outcome._tag) {
    case 'Linked':
      return null
    case 'SignInRequired':
      return `${outcome.message}. ${outcome.hint}`
    case 'ForgeRequestFailed':
      return `${outcome.forgeName} could not be read: ${outcome.message}`
    case 'AlreadyLinked':
    case 'InvalidText':
    case 'UnsupportedHost':
    case 'NoProjectRepository':
    case 'PullRequestNotFound':
    case 'ThreadNotFound':
      return outcome.message
  }
}

const LinkDialog = Schema.Struct({
  open: Schema.Boolean,
  text: Schema.String,
  submitting: Schema.Boolean,
  refusal: Schema.NullOr(Schema.String),
})

const closedLinkDialog = { open: false, text: '', submitting: false, refusal: null }

export const ThreadPullRequestsPanelModel = Schema.Struct({
  /** The params are read from the layout: until then nothing is asked for. */
  restored: Schema.Boolean,
  /** The thread the params name; `null` when they name none. */
  threadId: Schema.NullOr(ThreadId),
  /** The pull request key whose actions are open, one row at a time. */
  openMenu: Schema.NullOr(Schema.String),
  /** The pull request key being unlinked. */
  unlinking: Schema.NullOr(Schema.String),
  /** The pull request key whose link was just copied. */
  linkCopied: Schema.NullOr(Schema.String),
  /** Why the last unlink or copy did not go through, until the next one. */
  actionFailure: Schema.NullOr(Schema.String),
  linkDialog: LinkDialog,
  /** Each row's pull request action, by pull request key; a row left out is idle. */
  actions: Schema.Record(Schema.String, PullRequestActionState),
  /** The merge dialog, while it is open (one at a time). */
  mergeDialog: Schema.NullOr(MergeDialogState),
  /** The thread's links, as last read. */
  links: RemoteAnswer(ThreadPullRequestsPage, ThreadPullRequestsUnreadable),
})
export type ThreadPullRequestsPanelModel = typeof ThreadPullRequestsPanelModel.Type

const ThreadPullRequestsPanelDef = Html.component({
  name: 'ThreadPullRequestsPanel',
  model: ThreadPullRequestsPanelModel,
  message: ThreadPullRequestsPanelMessage,
  events: IslandEvents,
})

const readParamsCompleted = ThreadPullRequestsPanelDef.update('CompletedReadThreadPanelParams', ($, { params }) => {
  const threadId = Option.getOrNull(readThreadPullRequestsPanelParams(params))
  const restored = $.evolve({ restored: true, threadId })
  return threadId === null ? restored : restored.evolve({ links: readingAnswer }).run(ReadThreadPullRequests.make({ threadId }))
})

const submittedLinkForm = ThreadPullRequestsPanelDef.update('SubmittedLinkForm', $ => {
  const { threadId, linkDialog } = $.model
  if (threadId === null || linkDialog.submitting) {
    return $.model
  }
  // Text that is neither an address nor a number is refused here, without a round trip.
  const text = parsePullRequestLinkText(linkDialog.text)
  return text._tag === 'Invalid'
    ? $.evolve({ linkDialog: { ...linkDialog, refusal: text.message } })
    : $.evolve({ linkDialog: { ...linkDialog, submitting: true, refusal: null } }).run(LinkThreadPullRequest.make({ threadId, text: linkDialog.text }))
})

const succeededLink = ThreadPullRequestsPanelDef.update('SucceededLinkThreadPullRequest', ($, { outcome }) => {
  const refusal = linkRefusalOf(outcome)
  return readLinks(
    refusal === null ? $.evolve({ linkDialog: closedLinkDialog }) : $.evolve({ linkDialog: { ...$.model.linkDialog, submitting: false, refusal } }),
    $.model.threadId,
  )
})

const clickedUnlink = ThreadPullRequestsPanelDef.update('ClickedUnlink', ($, { pullRequest }) => {
  const { threadId } = $.model
  return threadId === null
    ? $.model
    : $.evolve({ unlinking: pullRequestTargetKey(pullRequest), actionFailure: null }).run(UnlinkThreadPullRequest.make({ threadId, pullRequest }))
})

/** What every `update` slice of the panel gets as `$`, for the helpers several slices share. */
type ThreadPullRequestsPanelUpdate = Parameters<typeof clickedUnlink>[0]

/** What `readLinks` takes: a step of the panel's `update`, or its `$`. */
type ThreadPullRequestsPanelStep = ReturnType<ThreadPullRequestsPanelUpdate['evolve']>

/** Reads the thread's links again, whatever their age; what shows stays meanwhile. */
const readLinks = (step: ThreadPullRequestsPanelStep | ThreadPullRequestsPanelUpdate, threadId: ThreadId | null) =>
  threadId === null ? step : step.evolve({ links: readingAnswer }).run(ReadThreadPullRequests.make({ threadId }))

/** A row's action, idle when it has none. */
const actionOf = (model: ThreadPullRequestsPanelModel, key: string): PullRequestActionState => model.actions[key] ?? idlePullRequestActionState

/** The actions with one row's replaced. */
const withAction = (model: ThreadPullRequestsPanelModel, key: string, state: PullRequestActionState) => ({ ...model.actions, [key]: state })

/** The row of a pull request (by its key) in the links shown now, with its actions; `null` when it is gone or not read yet. */
const rowOf = ($: ThreadPullRequestsPanelUpdate, key: string) => {
  const display = displayThreadPullRequests({ restored: true, hasThread: true, result: $.model.links })
  const { threadId } = $.model
  if (display._tag !== 'Listed' || threadId === null) {
    return null
  }
  const entry: ThreadPullRequestEntry | undefined = display.entries.find(each => pullRequestTargetKey(each.link.pullRequest) === key)
  const facts = entry === undefined ? null : rowActionFactsOf(entry, threadId)
  return entry === undefined || facts === null || entry.link.snapshot === null ? null : { threadId, key, entry, snapshot: entry.link.snapshot, facts }
}

/** Sends a row's action, unless one runs on that row already: a second press does nothing. */
const sendAction = ($: ThreadPullRequestsPanelUpdate, pullRequest: PullRequestTarget, action: PullRequestAction) => {
  const { threadId } = $.model
  const key = pullRequestTargetKey(pullRequest)
  return threadId === null || actionOf($.model, key).running !== null
    ? $.model
    : $.evolve({ actions: withAction($.model, key, startedPullRequestAction(action)) }).run(
        RunThreadPullRequestAction.make({ threadId, key, pullRequest, action }),
      )
}

/** Merge opens the dialog on what the row shows now: the methods the viewer may use, the repository's default, the head commit. */
const clickedMerge = ThreadPullRequestsPanelDef.update('ClickedMerge', ($, { pullRequest }) => {
  const row = rowOf($, pullRequestTargetKey(pullRequest))
  if (row === null || row.facts.control !== 'merge' || actionOf($.model, row.key).running !== null || $.model.mergeDialog !== null) {
    return $.model
  }
  const dialog = openedMergeDialog({
    pullRequest: row.entry.link.pullRequest,
    number: row.entry.link.pullRequest.number,
    title: row.snapshot.title,
    baseBranch: row.snapshot.baseBranch,
    headBranch: row.snapshot.headBranch,
    headSha: row.snapshot.headSha ?? null,
    methods: row.facts.permitted.mergeMethods,
    defaultMethod: row.snapshot.merge.defaultMergeMethod,
  })
  return dialog === null ? $.model : $.evolve({ mergeDialog: dialog, actions: withAction($.model, row.key, idlePullRequestActionState) })
})

const selectedMergeMethod = ThreadPullRequestsPanelDef.update('SelectedMergeMethod', ($, { method }) => {
  const dialog = $.model.mergeDialog
  return dialog === null || dialog.submitting || !dialog.methods.includes(method) ? $.model : $.evolve({ mergeDialog: { ...dialog, method } })
})

/** Merge in the dialog: the chosen method, pinned to the head commit seen when the dialog opened; once, however often it is pressed. */
const submittedMergeForm = ThreadPullRequestsPanelDef.update('SubmittedMergeForm', $ => {
  const dialog = $.model.mergeDialog
  const { threadId } = $.model
  const key = dialog === null ? '' : pullRequestTargetKey(dialog.pullRequest)
  if (dialog === null || threadId === null || dialog.submitting || actionOf($.model, key).running !== null) {
    return $.model
  }
  const action = mergeActionOfDialog(dialog)
  return $.evolve({ mergeDialog: { ...dialog, submitting: true }, actions: withAction($.model, key, startedPullRequestAction(action)) }).run(
    RunThreadPullRequestAction.make({ threadId, key, pullRequest: dialog.pullRequest, action }),
  )
})

/** The dialog closes once its merge answered; another row's answer leaves it open. */
const closedMergeDialogFor = (model: ThreadPullRequestsPanelModel, key: string) =>
  model.mergeDialog !== null && pullRequestTargetKey(model.mergeDialog.pullRequest) === key ? null : model.mergeDialog

const succeededRunAction = ThreadPullRequestsPanelDef.update('SucceededRunThreadPullRequestAction', ($, { key, output }) => {
  const state = actionOf($.model, key)
  return readLinks(
    state.lastAction === null
      ? $.evolve({})
      : $.evolve({
          actions: withAction($.model, key, settledPullRequestAction(state, state.lastAction, output)),
          mergeDialog: closedMergeDialogFor($.model, key),
        }),
    $.model.threadId,
  )
})

const failedRunAction = ThreadPullRequestsPanelDef.update('FailedRunThreadPullRequestAction', ($, { key, message }) =>
  readLinks(
    $.evolve({ actions: withAction($.model, key, failedPullRequestAction(actionOf($.model, key), message)), mergeDialog: closedMergeDialogFor($.model, key) }),
    $.model.threadId,
  ),
)

const clickedRetryAction = ThreadPullRequestsPanelDef.update('ClickedRetryPullRequestAction', ($, { pullRequest }) => {
  const sent = actionOf($.model, pullRequestTargetKey(pullRequest)).lastAction
  return sent === null ? $.model : sendAction($, pullRequest, sent)
})

const clickedReviewNewCommits = ThreadPullRequestsPanelDef.update('ClickedReviewNewCommits', ($, { pullRequest }) => {
  const { threadId } = $.model
  return threadId === null
    ? $.model
    : readLinks($.evolve({ actions: withAction($.model, pullRequestTargetKey(pullRequest), idlePullRequestActionState) }), threadId)
})

/** Puts a row's prompt into this thread's message box (`thread.open`, then `composer.type`), never sent. */
const handOff = ($: ThreadPullRequestsPanelUpdate, key: string, threadId: string, prompt: string) =>
  $.evolve({ actions: withAction($.model, key, { ...idlePullRequestActionState, outcome: { _tag: 'HandedOff', threadTitle: null } }) }).emit(
    ...threadHandoffEvents({ threadId, threadTitle: null, prompt }),
  )

/** What a prompt names of a row's pull request. */
const promptFactsOf = (row: NonNullable<ReturnType<typeof rowOf>>) => ({
  number: row.entry.link.pullRequest.number,
  title: row.snapshot.title,
  url: row.entry.link.url,
  headBranch: row.snapshot.headBranch,
  baseBranch: row.snapshot.baseBranch,
})

/** Fix checks reads the failing checks first, busy meanwhile; the prompt goes once they are read. */
const clickedFixChecks = ThreadPullRequestsPanelDef.update('ClickedFixChecks', ($, { pullRequest }) => {
  const row = rowOf($, pullRequestTargetKey(pullRequest))
  return row === null || row.facts.control !== 'fix' || actionOf($.model, row.key).running !== null
    ? $.model
    : $.evolve({ actions: withAction($.model, row.key, { ...idlePullRequestActionState, running: 'handoff' }) }).run(
        ReadFailingChecks.make({ key: row.key, pullRequest: row.entry.link.pullRequest }),
      )
})

/** The failing checks are read (or could not be): the prompt lists them (or points at the pull request's page). */
const readFailingChecks = ($: ThreadPullRequestsPanelUpdate, key: string, failingChecks: ReadonlyArray<FailingCheckForPrompt>) => {
  const row = rowOf($, key)
  if (row === null) {
    return $.evolve({ actions: withAction($.model, key, idlePullRequestActionState) })
  }
  return handOff($, key, row.threadId, fixChecksPrompt(promptFactsOf(row), failingChecks))
}

const clickedResolveConflicts = ThreadPullRequestsPanelDef.update('ClickedResolveConflicts', ($, { pullRequest }) => {
  const row = rowOf($, pullRequestTargetKey(pullRequest))
  return row === null || row.facts.control !== 'resolve' || actionOf($.model, row.key).running !== null
    ? $.model
    : handOff($, row.key, row.threadId, resolveConflictsPrompt(promptFactsOf(row)))
})

const refetchRequested = ThreadPullRequestsPanelDef.update($ => readLinks($, $.model.threadId))

/** The links' timer: read them again unless a read already runs. */
const linksTimerTicked = ThreadPullRequestsPanelDef.update('TickedLinksTimer', $ => ($.model.links.waiting ? $.model : readLinks($, $.model.threadId)))

export const ThreadPullRequestsPanelNoDeps = ThreadPullRequestsPanelDef.make({
  init: $ =>
    $.set({
      restored: false,
      threadId: null,
      openMenu: null,
      unlinking: null,
      linkCopied: null,
      actionFailure: null,
      linkDialog: closedLinkDialog,
      actions: {},
      mergeDialog: null,
      links: notAskedAnswer,
    }).run(ReadThreadPanelParams.make()),
  subscriptions: $ =>
    $.model.threadId === null
      ? []
      : [
          Subscription.make('thread-pull-requests-changes', $.model.threadId, threadLinksChanges),
          readAgainEvery('thread-pull-requests-timer', $.model.threadId, LINKS_READ_AGAIN_EVERY_MILLIS, () =>
            ThreadPullRequestsPanelMessage.TickedLinksTimer(),
          ),
        ],
  update: {
    CompletedReadThreadPanelParams: readParamsCompleted,
    ClickedPullRequest: ($, { pullRequest }) =>
      $.emit(IslandEvents.OpenPanel({ kind: PULL_REQUEST_PANEL_KIND, params: writePullRequestPanelParams(pullRequest), beside: true })),
    ToggledRowMenu: ($, { key }) => $.evolve({ openMenu: $.model.openMenu === key ? null : key, linkCopied: null }),
    PressedEscapeInRowMenu: $ => $.evolve({ openMenu: null }),
    ClickedCopyLink: ($, { key, url }) => $.evolve({ linkCopied: null, actionFailure: null }).run(CopyThreadPullRequestLink.make({ key, url })),
    SucceededCopyThreadPullRequestLink: ($, { key }) => $.evolve({ linkCopied: key }),
    FailedCopyThreadPullRequestLink: ($, { message }) => $.evolve({ actionFailure: message }),
    ClickedUnlink: clickedUnlink,
    SucceededUnlinkThreadPullRequest: ($, { outcome }) =>
      readLinks($.evolve({ unlinking: null, openMenu: null, actionFailure: outcome._tag === 'NotLinked' ? outcome.message : null }), $.model.threadId),
    FailedUnlinkThreadPullRequest: ($, { message }) =>
      readLinks($.evolve({ unlinking: null, actionFailure: `Could not unlink: ${message}` }), $.model.threadId),
    ClickedLinkPullRequest: $ => $.evolve({ linkDialog: { ...closedLinkDialog, open: true } }),
    RequestedCloseLinkDialog: $ => $.evolve({ linkDialog: closedLinkDialog }),
    UpdatedLinkText: ($, { text }) => $.evolve({ linkDialog: { ...$.model.linkDialog, text, refusal: null } }),
    SubmittedLinkForm: submittedLinkForm,
    SucceededLinkThreadPullRequest: succeededLink,
    FailedLinkThreadPullRequest: ($, { message }) =>
      readLinks($.evolve({ linkDialog: { ...$.model.linkDialog, submitting: false, refusal: message } }), $.model.threadId),
    ChangedThreadPullRequests: refetchRequested,
    SucceededReadThreadPullRequests: ($, { page }) => $.evolve({ links: answeredWith(page) }),
    FailedReadThreadPullRequests: ($, { failure }) => $.evolve({ links: answer => failedWith(answer, failure) }),
    TickedLinksTimer: linksTimerTicked,
    ClickedRetry: refetchRequested,
    ClickedReadyForReview: ($, { pullRequest }) => {
      const row = rowOf($, pullRequestTargetKey(pullRequest))
      return row === null || row.facts.control !== 'ready' ? $.model : sendAction($, pullRequest, PullRequestAction.cases.ready.make({}))
    },
    ClickedMerge: clickedMerge,
    RequestedCloseMergeDialog: $ => $.evolve({ mergeDialog: null }),
    SelectedMergeMethod: selectedMergeMethod,
    SubmittedMergeForm: submittedMergeForm,
    SucceededRunThreadPullRequestAction: succeededRunAction,
    FailedRunThreadPullRequestAction: failedRunAction,
    ClickedRetryPullRequestAction: clickedRetryAction,
    ClickedReviewNewCommits: clickedReviewNewCommits,
    ClickedFixChecks: clickedFixChecks,
    SucceededReadFailingChecks: ($, { key, failingChecks }) => readFailingChecks($, key, failingChecks),
    FailedReadFailingChecks: ($, { key }) => readFailingChecks($, key, []),
    ClickedResolveConflicts: clickedResolveConflicts,
  },
  view: (h, model) =>
    h.main
      .class(panelClasses.pageLane)
      .attr('data-pr-cockpit', 'thread-pull-requests')
      .children(
        ThreadPullRequestsContent(h, {
          display: displayThreadPullRequests({ restored: model.restored, hasThread: model.threadId !== null, result: model.links }),
          threadId: model.threadId ?? '',
          linkDialog: model.linkDialog,
          mergeDialog: model.mergeDialog,
          actions: model.actions,
          openMenu: model.openMenu,
          unlinking: model.unlinking,
          linkCopied: model.linkCopied,
          actionFailure: model.actionFailure,
        }),
      ),
})

/** The panel with the Commands it runs, each reading this instance's own params and the page's connection. */
export const ThreadPullRequestsPanel = ThreadPullRequestsPanelNoDeps.pipe(
  Component.provide(
    [
      ReadThreadPanelParams.layer,
      LinkThreadPullRequest.layer,
      UnlinkThreadPullRequest.layer,
      ReadThreadPullRequests.layer,
      CopyThreadPullRequestLink.layer,
      RunThreadPullRequestAction.layer,
      ReadFailingChecks.layer,
    ],
    { local: true },
  ),
)

export default { component: ThreadPullRequestsPanel, events: IslandEvents } satisfies IslandModule
