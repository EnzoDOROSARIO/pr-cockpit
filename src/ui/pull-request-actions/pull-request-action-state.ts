import { Schema } from 'effect'
import type { PullRequestActionOutput } from '../../../plugin/contracts/pull-request-action-contract.ts'
import { MergeMethod } from '../../../plugin/domain/forge-capabilities.ts'
import { PullRequestAction } from '../../../plugin/domain/pull-request-action.ts'
import type { MergeStatus } from '../../../plugin/domain/pull-request-detail.ts'
import { PullRequestTarget } from '../../../plugin/domain/pull-request-target.ts'
import type { PullRequestStatusLine } from '../components/pull-request-status-line.ts'

/**
 * The pull request actions both panels offer in place of the status line (Ready for review, Merge, Fix checks, Resolve
 * conflicts): which one a pull request gets, what an action is doing and how it ended, and the merge dialog's state.
 * Pure Schemas and functions, so the Pull request panel (one pull request) and the Linked pull requests panel (one per
 * row) keep the same rules in their own Models.
 */

/** The control the action place shows: one of the four buttons, or the status line's words. */
export type PullRequestActionControl = 'ready' | 'merge' | 'fix' | 'resolve' | 'status'

/** The thread Fix checks and Resolve conflicts hand over to, and how many threads link the pull request. */
export interface HandoffThread {
  readonly threadId: string
  /** `null` when the panel does not know it (the thread panel names its own thread by id only). */
  readonly title: string | null
  /** How many unarchived threads link the pull request; this one is the most recently linked. */
  readonly linkedCount: number
}

/**
 * Which control the action place shows, from the status line's next action (already gated on the forge's capabilities
 * and the viewer's permissions, `permittedPullRequestActions`): Ready for review for a draft the viewer may mark ready;
 * Merge when merging is permitted, not blocked by the repository's rules and the head commit is known (a merge is pinned
 * to it); Fix checks and Resolve conflicts only when a thread can take the prompt; the status line's words otherwise
 * (checks running, blocked, waiting for someone who can merge, merged, closed).
 */
export const pullRequestActionControlOf = (facts: {
  readonly status: PullRequestStatusLine
  readonly mergeStatus: MergeStatus
  readonly headSha: string | null
  readonly handoff: HandoffThread | null
}): PullRequestActionControl => {
  switch (facts.status.action) {
    case 'ready':
      return 'ready'
    case 'merge':
      return facts.mergeStatus !== 'blocked' && facts.headSha !== null && facts.headSha !== '' ? 'merge' : 'status'
    case 'fix':
      return facts.handoff === null ? 'status' : 'fix'
    case 'resolve':
      return facts.handoff === null ? 'status' : 'resolve'
    case 'none':
      return 'status'
  }
}

/** What an action is doing: marking ready, merging, or reading the checks a Fix checks prompt lists. */
export const PullRequestActionRunning = Schema.Literals(['ready', 'merge', 'handoff'])
export type PullRequestActionRunning = typeof PullRequestActionRunning.Type

/**
 * How the last action ended, shown on the pull request until the next one: marked ready or merged (until the refreshed
 * pull request shows it), commits pushed since the merge dialog opened (`HeadMoved`), refused with the forge's or PR
 * Cockpit's reason, failed (Retry sends it again), or handed over to a thread.
 */
export const PullRequestActionOutcome = Schema.TaggedUnion({
  MarkedReady: {},
  Merged: {},
  HeadMoved: { headSha: Schema.String },
  Refused: { message: Schema.String },
  Failed: { message: Schema.String },
  HandedOff: { threadTitle: Schema.NullOr(Schema.String) },
})
export type PullRequestActionOutcome = typeof PullRequestActionOutcome.Type

/** One pull request's action: what runs, how the last one ended, and the last action sent (what Retry sends again). */
export const PullRequestActionState = Schema.Struct({
  running: Schema.NullOr(PullRequestActionRunning),
  outcome: Schema.NullOr(PullRequestActionOutcome),
  lastAction: Schema.NullOr(PullRequestAction),
})
export type PullRequestActionState = typeof PullRequestActionState.Type

/** Nothing running, nothing to say. */
export const idlePullRequestActionState: PullRequestActionState = { running: null, outcome: null, lastAction: null }

/** An action just sent: it runs, the last outcome goes, and Retry will send it again. */
export const startedPullRequestAction = (action: PullRequestAction): PullRequestActionState => ({
  running: action._tag,
  outcome: null,
  lastAction: action,
})

/** How an action's answer reads on the pull request. */
export const outcomeOfPullRequestActionOutput = (action: PullRequestAction, output: PullRequestActionOutput): PullRequestActionOutcome => {
  switch (output._tag) {
    case 'Done':
      return action._tag === 'merge' ? { _tag: 'Merged' } : { _tag: 'MarkedReady' }
    case 'HeadMoved':
      return { _tag: 'HeadMoved', headSha: output.headSha }
    case 'NotPermitted':
    case 'Blocked':
    case 'NotFound':
    case 'UnsupportedHost':
      return { _tag: 'Refused', message: output.message }
    case 'SignInRequired':
      return { _tag: 'Failed', message: `${output.message}. ${output.hint}` }
    case 'ForgeRequestFailed':
      return { _tag: 'Failed', message: `${output.forgeName} could not do it: ${output.message}` }
  }
}

/** The state after an action's answer: nothing running, its outcome shown, the action kept for Retry. */
export const settledPullRequestAction = (
  state: PullRequestActionState,
  action: PullRequestAction,
  output: PullRequestActionOutput,
): PullRequestActionState => ({
  ...state,
  running: null,
  outcome: outcomeOfPullRequestActionOutput(action, output),
})

/** The state after the call itself failed (the connection, a refusal by the page): Retry sends the action again. */
export const failedPullRequestAction = (state: PullRequestActionState, message: string): PullRequestActionState => ({
  ...state,
  running: null,
  outcome: { _tag: 'Failed', message },
})

/**
 * The merge dialog: which pull request (named by `#number`, title and `base ← head`), the head commit seen when it
 * opened (what Confirm pins the merge to), the methods to choose from, the one chosen, and whether the merge was sent.
 */
export const MergeDialogState = Schema.Struct({
  pullRequest: PullRequestTarget,
  number: Schema.Int,
  title: Schema.String,
  baseBranch: Schema.String,
  headBranch: Schema.String,
  headSha: Schema.NonEmptyString,
  methods: Schema.Array(MergeMethod),
  method: MergeMethod,
  submitting: Schema.Boolean,
})
export type MergeDialogState = typeof MergeDialogState.Type

/** The method a merge dialog opens on: the repository's default when it may be used, else the first that may. */
export const initialMergeMethod = (methods: ReadonlyArray<MergeMethod>, defaultMethod: MergeMethod | null): MergeMethod | null =>
  defaultMethod !== null && methods.includes(defaultMethod) ? defaultMethod : (methods[0] ?? null)

/** The merge dialog for a pull request as the panel shows it; `null` when no method may be used or no head is known. */
export const openedMergeDialog = (facts: {
  readonly pullRequest: PullRequestTarget
  readonly number: number
  readonly title: string
  readonly baseBranch: string
  readonly headBranch: string
  readonly headSha: string | null
  /** The merge methods both the forge and the repository allow (`permittedPullRequestActions`). */
  readonly methods: ReadonlyArray<MergeMethod>
  readonly defaultMethod: MergeMethod | null
}): MergeDialogState | null => {
  const method = initialMergeMethod(facts.methods, facts.defaultMethod)
  return method === null || facts.headSha === null || facts.headSha === ''
    ? null
    : {
        pullRequest: facts.pullRequest,
        number: facts.number,
        title: facts.title,
        baseBranch: facts.baseBranch,
        headBranch: facts.headBranch,
        headSha: facts.headSha,
        methods: facts.methods,
        method,
        submitting: false,
      }
}

/** The merge a confirmed dialog sends: its method, pinned to the head seen when it opened. */
export const mergeActionOfDialog = (dialog: MergeDialogState): PullRequestAction =>
  PullRequestAction.cases.merge.make({ method: dialog.method, expectedHeadSha: dialog.headSha })

/** The Fix checks or Resolve conflicts button's words and tooltip, naming the thread when several link the pull request. */
export const handoffButtonText = (control: 'fix' | 'resolve', thread: HandoffThread): { readonly label: string; readonly tip: string } => {
  const verb = control === 'fix' ? 'Fix checks' : 'Resolve conflicts'
  const named = thread.title === null ? 'this thread' : `“${thread.title}”`
  const label = thread.linkedCount > 1 && thread.title !== null ? `${verb} in “${thread.title}”` : verb
  const among = thread.linkedCount > 1 ? `, the most recently linked of ${thread.linkedCount} threads` : ''
  return { label, tip: `Puts a prompt in the message box of ${named}${among}, for you to review and send` }
}
