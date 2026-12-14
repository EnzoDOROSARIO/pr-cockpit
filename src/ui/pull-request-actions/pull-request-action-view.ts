import type { Html } from '@effect/ui/html'
import { Dialog } from '@effect/ui-kit'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { closeButton, dialogClasses } from '@notrecode/web-plugin/dialog-chrome'
import { iconMasks } from '@notrecode/web-plugin/icons'
import type { MergeMethod } from '../../../plugin/domain/forge-capabilities.ts'
import { PullRequestStatusLineText } from '../components/pull-request-status-line.ts'
import type { PullRequestStatusLine } from '../components/pull-request-status-line.ts'
import { css } from '../design/css.ts'
import type { MergeDialogState, PullRequestActionControl, PullRequestActionState } from './pull-request-action-state.ts'

/**
 * The pull request actions' view functions, shared by the Pull request panel and the Linked pull requests panel: the
 * action place (a button in place of the status line, its progress and how it ended) and the merge dialog. Each panel
 * passes its own messages, so the functions are generic over them.
 */

/** The messages the action place sends, as the panel builds them for this pull request. */
export interface PullRequestActionMessages<M> {
  readonly clickedReadyForReview: M
  readonly clickedMerge: M
  readonly clickedFixChecks: M
  readonly clickedResolveConflicts: M
  readonly clickedRetry: M
  readonly clickedReviewNewCommits: M
}

/** What the action place draws. */
export interface PullRequestActionPlaceOptions<M> {
  readonly status: PullRequestStatusLine
  readonly control: PullRequestActionControl
  /** The Fix checks or Resolve conflicts button's words and tooltip; `null` when neither is offered. */
  readonly handoff: { readonly label: string; readonly tip: string } | null
  readonly state: PullRequestActionState
  /** A row of a list: smaller words. */
  readonly compact?: boolean
  readonly messages: PullRequestActionMessages<M>
}

const styles = {
  /** Above a row's full-size link, so the buttons take their own presses. */
  place: css.class({ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.75, minWidth: 0 }),
  line: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, minWidth: 0 }),
  icon: css.class({ marginInlineEnd: 0.5 }),
  note: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
  refusal: css.class({ margin: 0, color: 'danger-ink', fontSize: 'sm', overflowWrap: 'anywhere' }),
  dialogText: css.class({ margin: 0, fontSize: 'sm', overflowWrap: 'anywhere' }),
  dialogNumber: css.class({ fontFamily: 'mono', fontVariantNumeric: 'tabular-nums', fontWeight: 'medium' }),
  branches: css.class({ margin: 0, color: 'fg-muted', fontFamily: 'mono', fontSize: 'xs', overflowWrap: 'anywhere' }),
  form: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, margin: 0 }),
  methods: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, margin: 0, padding: 0, borderWidth: 0 }),
  legend: css.class({ marginBottom: 0.5, padding: 0, fontSize: 'sm', fontWeight: 'medium' }),
  method: css.class({ display: 'flex', alignItems: 'flex-start', gap: 1, fontSize: 'sm', cursor: 'pointer' }),
  methodHint: css.class({ display: 'block', color: 'fg-muted', fontSize: 'xs' }),
}

/** What a busy button says while its action runs. */
const runningLabels = { ready: 'Marking ready…', merge: 'Merging…', handoff: 'Preparing the prompt…' } as const

/** The button that stands for the next action, or the status line's words. */
const PrimaryControl = <M>(h: Html.H<M>, options: PullRequestActionPlaceOptions<M>) => {
  const { messages } = options
  switch (options.control) {
    case 'ready':
      return h.button
        .attr('type', 'button')
        .class(buttonClasses.primarySm)
        .attr('data-pr-action-button', 'ready')
        .on('click', messages.clickedReadyForReview)
        .children('Ready for review')
    case 'merge':
      return h.button
        .attr('type', 'button')
        .class(buttonClasses.primarySm)
        .attr('data-pr-action-button', 'merge')
        .attr('aria-haspopup', 'dialog')
        .on('click', messages.clickedMerge)
        .children(h.span.class(`${iconMasks.merge} ${styles.icon}`).attr('aria-hidden', 'true'), 'Merge')
    case 'fix':
    case 'resolve':
      return h.button
        .attr('type', 'button')
        .class(buttonClasses.secondarySm)
        .attr('data-pr-action-button', options.control)
        .attr('data-tip', options.handoff?.tip)
        .attr('aria-description', options.handoff?.tip)
        .on('click', options.control === 'fix' ? messages.clickedFixChecks : messages.clickedResolveConflicts)
        .children(options.handoff?.label ?? (options.control === 'fix' ? 'Fix checks' : 'Resolve conflicts'))
    case 'status':
      return PullRequestStatusLineText(h, { status: options.status, ...(options.compact === undefined ? null : { compact: options.compact }) })
  }
}

/** What the last action said, under the control: head moved (with Review new commits), refused, failed (with Retry), handed over. */
const OutcomeNote = <M>(h: Html.H<M>, options: PullRequestActionPlaceOptions<M>) => {
  const { outcome } = options.state
  switch (outcome?._tag) {
    case undefined:
    case 'MarkedReady':
    case 'Merged':
      return null
    case 'HeadMoved':
      return h.div
        .class(styles.line)
        .attr('data-pr-action-outcome', 'head-moved')
        .children(
          h.p.class(styles.refusal).attr('role', 'alert').children('New commits were pushed since you opened this dialog.'),
          h.button.attr('type', 'button').class(buttonClasses.secondarySm).on('click', options.messages.clickedReviewNewCommits).children('Review new commits'),
        )
    case 'Refused':
      return h.p.class(styles.refusal).attr('role', 'alert').attr('data-pr-action-outcome', 'refused').children(outcome.message)
    case 'Failed':
      return h.div
        .class(styles.line)
        .attr('data-pr-action-outcome', 'failed')
        .children(
          h.p.class(styles.refusal).attr('role', 'alert').children(outcome.message),
          h.button.attr('type', 'button').class(buttonClasses.secondarySm).on('click', options.messages.clickedRetry).children('Retry'),
        )
    case 'HandedOff':
      return h.p
        .class(styles.note)
        .attr('role', 'status')
        .attr('data-pr-action-outcome', 'handed-off')
        .children(
          `Prompt put in the message box of ${outcome.threadTitle === null ? 'the thread' : `“${outcome.threadTitle}”`}: review it there, then send it.`,
        )
  }
}

/**
 * The action place (`div[data-pr-action]`, the control as its value): a busy button while an action runs; "Marked ready
 * for review" or "Merged" until the refreshed pull request shows it; otherwise the next action's button or the status
 * line's words, then what the last action said.
 */
export const PullRequestActionPlace = <M>(h: Html.H<M>, options: PullRequestActionPlaceOptions<M>) => {
  const { running, outcome } = options.state
  const settling =
    (outcome?._tag === 'MarkedReady' && options.control === 'ready') || (outcome?._tag === 'Merged' && options.control === 'merge') ? outcome._tag : null
  return h.div
    .class(styles.place)
    .attr('data-pr-action', options.control)
    .children(
      running !== null
        ? h.button
            .attr('type', 'button')
            .class(running === 'handoff' ? buttonClasses.secondarySm : buttonClasses.primarySm)
            .attr('aria-busy', 'true')
            .attr('data-pr-action-button', running)
            .disabled(true)
            .children(runningLabels[running])
        : settling !== null
          ? h.p
              .class(styles.note)
              .attr('role', 'status')
              .attr('data-pr-action-outcome', settling === 'Merged' ? 'merged' : 'marked-ready')
              .children(settling === 'Merged' ? 'Merged' : 'Marked ready for review')
          : PrimaryControl(h, options),
      running === null && settling === null && OutcomeNote(h, options),
    )
}

/** How the merge dialog names each method, and what it does. */
const mergeMethodTexts: Readonly<Record<MergeMethod, { readonly label: string; readonly hint: (base: string) => string }>> = {
  merge: { label: 'Merge commit', hint: () => 'Keeps every commit and adds a merge commit.' },
  squash: { label: 'Squash', hint: () => 'Combines every commit into one.' },
  rebase: { label: 'Rebase', hint: base => `Replays each commit onto ${base}.` },
}

/** The messages the merge dialog sends. */
export interface MergeDialogMessages<M> {
  readonly requestedClose: M
  readonly selectedMethod: (method: MergeMethod) => M
  readonly submitted: M
}

/**
 * The merge dialog (the kit's `Dialog`, `[data-pr-merge-dialog]`): "Merge pull request?", the pull request's `#number`
 * and title, `base ← head`, a choice among the methods the repository allows (its default chosen when it opened), Cancel
 * and Merge. Merge sends the head commit seen when the dialog opened; while the merge runs it is busy and sends nothing
 * more. Drawn only while open, so each opening mounts it fresh.
 */
export const MergePullRequestDialog = <M>(
  h: Html.H<M>,
  options: { readonly id: string; readonly dialog: MergeDialogState; readonly messages: MergeDialogMessages<M> },
) => {
  const { dialog, messages } = options
  return Dialog(h, {
    key: options.id,
    props: { open: true, id: options.id },
    onEmit: { RequestedOpen: () => undefined, RequestedClose: () => messages.requestedClose, Settled: () => undefined },
    view: kitDialog =>
      h.div.attr('data-pr-merge-dialog', `${dialog.pullRequest.repository}#${dialog.number}`).children(
        kitDialog.portal(h.dialog)?.children(
          kitDialog.backdrop(h.div.class(dialogClasses.backdrop)),
          kitDialog.viewport(h.div.class(dialogClasses.layer)).children(
            kitDialog.popup(h.div.class(dialogClasses.sheet)).children(
              h.div
                .class(dialogClasses.head)
                .children(
                  kitDialog.title(h.h2.class(dialogClasses.title)).children('Merge pull request?'),
                  closeButton(h, { onPress: messages.requestedClose }),
                ),
              h.p
                .class(styles.dialogText)
                .attr('data-pr-merge-dialog-pull-request', '')
                .children(h.span.class(styles.dialogNumber).children(`#${dialog.number}`), ` ${dialog.title}`),
              h.p
                .class(styles.branches)
                .attr('aria-label', `Merging ${dialog.headBranch} into ${dialog.baseBranch}`)
                .attr('data-pr-merge-dialog-branches', '')
                .children(`${dialog.baseBranch} ← ${dialog.headBranch}`),
              h.form
                .class(styles.form)
                .attr('novalidate', '')
                .on('submit', () => messages.submitted)
                .children(
                  h.fieldset.class(styles.methods).children(
                    h.legend.class(styles.legend).children('Merge method'),
                    dialog.methods.map(method =>
                      h.label
                        .key(method)
                        .class(styles.method)
                        .children(
                          h.input
                            .attr('type', 'radio')
                            .attr('name', `${options.id}-method`)
                            .attr('value', method)
                            .attr('data-pr-merge-method', method)
                            .checked(dialog.method === method)
                            .on('change', () => messages.selectedMethod(method)),
                          h.span.children(
                            mergeMethodTexts[method].label,
                            h.span.class(styles.methodHint).children(mergeMethodTexts[method].hint(dialog.baseBranch)),
                          ),
                        ),
                    ),
                  ),
                  h.div.class(dialogClasses.actions).children(
                    h.button
                      .attr('type', 'button')
                      .class(buttonClasses.secondarySm)
                      .attr('data-pr-merge-cancel', '')
                      .on('click', messages.requestedClose)
                      .children('Cancel'),
                    h.button
                      .attr('type', 'submit')
                      .class(buttonClasses.primarySm)
                      .attr('aria-busy', String(dialog.submitting))
                      .attr('data-pr-merge-confirm', '')
                      .disabled(dialog.submitting)
                      .children(dialog.submitting ? 'Merging…' : 'Merge'),
                  ),
                ),
            ),
          ),
        ),
      ),
  })
}
