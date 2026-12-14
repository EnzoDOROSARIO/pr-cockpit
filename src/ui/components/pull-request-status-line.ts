import type { Html } from '@effect/ui/html'
import type { PermittedPullRequestActions } from '../../../plugin/domain/forge-capabilities.ts'
import { nextPullRequestAction } from '../../../plugin/domain/next-action.ts'
import type { NextPullRequestAction } from '../../../plugin/domain/next-action.ts'
import type { PullRequestDetail } from '../../../plugin/domain/pull-request-detail.ts'
import type { ChecksState } from '../../../plugin/domain/pull-request.ts'
import { css } from '../design/css.ts'

/**
 * A pull request's status line: where it stands, in a few words, from the domain's next action
 * (`nextPullRequestAction`). The Pull request panel and the Linked pull requests panel draw it in their action place
 * (`PullRequestActionPlace`, src/ui/pull-request-actions/) when no button stands for `action`: no permission, checks
 * running, blocked by the repository's rules, no linked thread for Fix checks or Resolve conflicts, merged or closed.
 */

/** What the status line reads of a pull request: its state, draft flag, mergeability and merge facts (a detail or a link's snapshot). */
export type PullRequestStatusFacts = Pick<PullRequestDetail, 'state' | 'isDraft' | 'mergeability' | 'merge'>

/** How the status line reads: good to go, waiting, blocked, or done. */
export type StatusLineTone = 'success' | 'waiting' | 'danger' | 'neutral'

/** The status line: the next action it stands for, its words and its tone. */
export interface PullRequestStatusLine {
  readonly action: NextPullRequestAction
  readonly label: string
  readonly tone: StatusLineTone
}

/**
 * Where a pull request stands. `checks` is the newest rollup the panel holds (its checks answer, which refreshes more
 * often than the detail's own): merged or closed, conflicts, a draft, failing checks, running checks, ready to merge
 * (or blocked by the repository's rules), or waiting for someone who may merge it.
 */
export const pullRequestStatusLine = (detail: PullRequestStatusFacts, permitted: PermittedPullRequestActions, checks: ChecksState): PullRequestStatusLine => {
  const action = nextPullRequestAction({ ...detail, checksState: checks }, permitted)
  if (detail.state === 'merged') {
    return { action, label: 'Merged', tone: 'neutral' }
  }
  if (detail.state === 'closed') {
    return { action, label: 'Closed without merging', tone: 'neutral' }
  }
  switch (action) {
    case 'resolve':
      return { action, label: 'Has conflicts', tone: 'danger' }
    case 'ready':
      return { action, label: 'Draft', tone: 'neutral' }
    case 'fix':
      return { action, label: 'Checks failing', tone: 'danger' }
    case 'merge':
      return detail.merge.status === 'blocked'
        ? { action, label: 'Merging is blocked by the repository’s rules', tone: 'waiting' }
        : { action, label: 'Ready to merge', tone: 'success' }
    case 'none':
      if (detail.isDraft) {
        return { action, label: 'Draft', tone: 'neutral' }
      }
      return checks === 'pending'
        ? { action, label: 'Checks running', tone: 'waiting' }
        : { action, label: 'Waiting for someone who can merge', tone: 'waiting' }
  }
}

const styles = {
  statusLine: css.class({ margin: 0, fontSize: 'md', fontWeight: 'medium' }),
  compact: css.class({ fontSize: 'sm' }),
}

/** The status line's colour for its tone. */
const statusLineTones: Readonly<Record<StatusLineTone, string>> = {
  success: css.class({ color: 'success-ink' }),
  waiting: css.class({ color: 'warning-ink' }),
  danger: css.class({ color: 'danger-ink' }),
  neutral: css.class({ color: 'fg-muted' }),
}

/**
 * The status line (`p[data-pr-status-line]`, its action and tone as attributes), in its tone's colour; `compact` for a
 * row of a list. Non-interactive: the action place draws a button instead when one stands for the next action.
 */
export const PullRequestStatusLineText = <M>(h: Html.H<M>, options: { readonly status: PullRequestStatusLine; readonly compact?: boolean }) =>
  h.p
    .class(`${styles.statusLine} ${options.compact === true ? styles.compact : ''} ${statusLineTones[options.status.tone]}`)
    .attr('data-pr-status-line', options.status.action)
    .attr('data-pr-status-tone', options.status.tone)
    .children(options.status.label)
