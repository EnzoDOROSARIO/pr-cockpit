import type { Html } from '@effect/ui/html'
import { iconMasks } from '@notrecode/web-plugin/icons'
import type { AggregatePullRequestState } from '../../../plugin/domain/current-pull-request.ts'
import type { CheckOutcome } from '../../../plugin/domain/checks-rollup.ts'
import type { ReviewerState } from '../../../plugin/domain/pull-request-detail.ts'
import type { ChecksState, PullRequestListEntry, ReviewDecision } from '../../../plugin/domain/pull-request.ts'
import { css } from '../design/css.ts'
import { pullRequestGlyphs } from './pull-request-glyphs.ts'

/**
 * A pull request's status as icons: its state (open, draft, closed, merged) with a conflict mark, its checks, its
 * review decision, one check's status and one reviewer's state. Each icon is an image with its own accessible name and
 * tooltip (`data-tip`, the page's tooltip), so a colour never carries meaning alone. The PR list rows, the Pull
 * request panel, the Linked pull requests panel and the thread list's row badge draw them.
 */

/** A pull request's state as a person reads it: a draft is its own state while it is open. */
export type PullRequestDisplayState = 'open' | 'draft' | 'closed' | 'merged'

/** The state a row shows: `draft` for an open draft, else the forge's state. */
export const pullRequestDisplayState = (entry: Pick<PullRequestListEntry, 'state' | 'isDraft'>): PullRequestDisplayState =>
  entry.state === 'open' && entry.isDraft ? 'draft' : entry.state

const displayStateLabels: Readonly<Record<PullRequestDisplayState, string>> = {
  open: 'Open',
  draft: 'Draft',
  closed: 'Closed',
  merged: 'Merged',
}

/** The state's name, as its icon reads (`Open`, `Draft`, `Closed`, `Merged`). */
export const pullRequestStateLabel = (state: PullRequestDisplayState): string => displayStateLabels[state]

/** What a checks icon says, or `null` when no check ran (no icon then). */
export const checksStateLabel = (checks: ChecksState): string | null => {
  switch (checks) {
    case 'passing':
      return 'All checks have passed'
    case 'failing':
      return 'Some checks were not successful'
    case 'pending':
      return "Some checks haven't completed yet"
    case 'none':
      return null
  }
}

/** What a review icon says, or `null` when the repository requires no review and nobody decided (no icon then). */
export const reviewDecisionLabel = (decision: ReviewDecision): string | null => {
  switch (decision) {
    case 'approved':
      return 'Approved'
    case 'changes-requested':
      return 'Changes requested'
    case 'review-required':
      return 'Awaiting review'
    case 'none':
      return null
  }
}

/**
 * What the conflict mark says (`Conflicts with main`), or `null` with no mark: only an open pull request whose branch
 * conflicts with its base is marked, as merge readiness ranks it; a closed one's conflict no longer matters.
 */
export const conflictLabelOf = (entry: Pick<PullRequestListEntry, 'state' | 'mergeability' | 'baseBranch'>): string | null =>
  entry.state === 'open' && entry.mergeability === 'conflicting' ? `Conflicts with ${entry.baseBranch}` : null

const tones = {
  open: css.class({ color: 'success' }),
  draft: css.class({ color: 'fg-muted' }),
  closed: css.class({ color: 'danger' }),
  merged: css.class({ color: 'accent' }),
  passing: css.class({ color: 'success' }),
  failing: css.class({ color: 'danger' }),
  pending: css.class({ color: 'warning' }),
  approved: css.class({ color: 'success' }),
  changesRequested: css.class({ color: 'danger' }),
  reviewRequired: css.class({ color: 'fg-subtle' }),
  subtle: css.class({ color: 'fg-subtle' }),
}

const styles = {
  /** The state glyph and its conflict mark: the mark sits on the glyph's lower right, over a ring of the row's surface. */
  stateIcon: css.class({ position: 'relative', display: 'inline-flex', flex: 'none' }),
  conflictMark: css.class({
    position: 'absolute',
    right: '-4px',
    bottom: '-4px',
    display: 'inline-flex',
    padding: 'px',
    borderRadius: 'full',
    backgroundColor: 'bg',
    color: 'danger',
  }),
}

const stateGlyphs: Readonly<Record<PullRequestDisplayState, string>> = {
  open: pullRequestGlyphs.open,
  draft: pullRequestGlyphs.draft,
  closed: pullRequestGlyphs.closed,
  merged: pullRequestGlyphs.merged,
}

/** Each state's colour as a text class (open `success`, draft neutral, closed `danger`, merged `accent`): its icon's, and its `#number`'s in the Pull request panel. */
export const pullRequestStateTones: Readonly<Record<PullRequestDisplayState, string>> = {
  open: tones.open,
  draft: tones.draft,
  closed: tones.closed,
  merged: tones.merged,
}

/** One labelled glyph: an image to assistive technology, with the page's tooltip. */
const LabelledGlyph = <M>(h: Html.H<M>, options: { readonly glyph: string; readonly tone: string; readonly label: string }) =>
  h.span.class(`${options.glyph} ${options.tone}`).attr('role', 'img').attr('aria-label', options.label).attr('data-tip', options.label)

/**
 * The state icon: the state's glyph in its colour (open `success`, draft neutral, closed `danger`, merged `accent`), and
 * a warning triangle in `danger` over it while the branch conflicts with its base.
 */
export const PullRequestStateIcon = <M>(h: Html.H<M>, entry: Pick<PullRequestListEntry, 'state' | 'isDraft' | 'mergeability' | 'baseBranch'>) => {
  const state = pullRequestDisplayState(entry)
  const conflict = conflictLabelOf(entry)
  return h.span
    .class(styles.stateIcon)
    .attr('data-pull-request-state', state)
    .children(
      LabelledGlyph(h, { glyph: stateGlyphs[state], tone: pullRequestStateTones[state], label: pullRequestStateLabel(state) }),
      conflict !== null &&
        h.span
          .class(styles.conflictMark)
          .attr('data-pull-request-conflict', '')
          .children(LabelledGlyph(h, { glyph: pullRequestGlyphs.conflict, tone: tones.closed, label: conflict })),
    )
}

/** What a pull request not read from its forge yet shows instead of its state. */
export const WAITING_FOR_FORGE_STATE_LABEL = 'Waiting for forge state'

/** A neutral clock in place of a state icon, for a linked pull request whose state has not been read yet. */
export const WaitingForForgeStateIcon = <M>(h: Html.H<M>) =>
  LabelledGlyph(h, { glyph: iconMasks.clock, tone: tones.subtle, label: WAITING_FOR_FORGE_STATE_LABEL }).attr('data-pull-request-state', 'unknown')

/**
 * The glyph of a thread's aggregate state (`aggregatePullRequestState`), decorative: the row badge names the state in its
 * own label. A neutral clock while no link has been read.
 */
export const AggregateStateGlyph = <M>(h: Html.H<M>, state: AggregatePullRequestState) =>
  h.span
    .class(state === 'unknown' ? `${iconMasks.clock} ${tones.subtle}` : `${stateGlyphs[state]} ${pullRequestStateTones[state]}`)
    .attr('aria-hidden', 'true')
    .attr('data-pull-request-state', state)

const checksGlyphs = {
  passing: { glyph: pullRequestGlyphs.checksPassing, tone: tones.passing },
  failing: { glyph: pullRequestGlyphs.checksFailing, tone: tones.failing },
  pending: { glyph: pullRequestGlyphs.checksPending, tone: tones.pending },
} as const

/** The checks icon (passing `success`, failing `danger`, pending `warning`), or nothing when no check ran. */
export const ChecksStateIcon = <M>(h: Html.H<M>, checks: ChecksState) => {
  const label = checksStateLabel(checks)
  return checks === 'none' || label === null ? false : LabelledGlyph(h, { ...checksGlyphs[checks], label }).attr('data-checks-state', checks)
}

const reviewGlyphs = {
  approved: { glyph: pullRequestGlyphs.reviewApproved, tone: tones.approved },
  'changes-requested': { glyph: pullRequestGlyphs.reviewChangesRequested, tone: tones.changesRequested },
  'review-required': { glyph: pullRequestGlyphs.reviewRequired, tone: tones.reviewRequired },
} as const

/** The review icon (approved `success`, changes requested `danger`, awaiting review neutral), or nothing for `none`. */
export const ReviewDecisionIcon = <M>(h: Html.H<M>, decision: ReviewDecision) => {
  const label = reviewDecisionLabel(decision)
  return decision === 'none' || label === null ? false : LabelledGlyph(h, { ...reviewGlyphs[decision], label }).attr('data-review-decision', decision)
}

/** What one check's status says, as its icon reads. */
export const checkStatusLabel = (status: CheckOutcome): string => {
  switch (status) {
    case 'success':
      return 'Successful'
    case 'failure':
      return 'Failed'
    case 'cancelled':
      return 'Cancelled'
    case 'pending':
      return 'In progress'
    case 'action-required':
      return 'Waiting for an action'
    case 'neutral':
      return 'Neutral'
    case 'skipped':
      return 'Skipped'
  }
}

const checkStatusGlyphs: Readonly<Record<CheckOutcome, { readonly glyph: string; readonly tone: string }>> = {
  success: { glyph: pullRequestGlyphs.checksPassing, tone: tones.passing },
  failure: { glyph: pullRequestGlyphs.checksFailing, tone: tones.failing },
  cancelled: { glyph: pullRequestGlyphs.checkCancelled, tone: tones.failing },
  pending: { glyph: pullRequestGlyphs.checksPending, tone: tones.pending },
  'action-required': { glyph: pullRequestGlyphs.checkActionRequired, tone: tones.pending },
  neutral: { glyph: pullRequestGlyphs.checkNeutral, tone: tones.subtle },
  skipped: { glyph: pullRequestGlyphs.checkSkipped, tone: tones.subtle },
}

/** One check's status icon: failed and cancelled `danger`, waiting `warning`, passed `success`, neutral and skipped quiet. */
export const CheckStatusIcon = <M>(h: Html.H<M>, status: CheckOutcome) =>
  LabelledGlyph(h, { ...checkStatusGlyphs[status], label: checkStatusLabel(status) }).attr('data-check-status', status)

/** What one reviewer's state says, as its icon reads. */
export const reviewerStateLabel = (state: ReviewerState): string => {
  switch (state) {
    case 'approved':
      return 'Approved'
    case 'changes-requested':
      return 'Requested changes'
    case 'commented':
      return 'Commented'
    case 'pending-request':
      return 'Review requested'
  }
}

const reviewerStateGlyphs: Readonly<Record<ReviewerState, { readonly glyph: string; readonly tone: string }>> = {
  approved: { glyph: pullRequestGlyphs.reviewApproved, tone: tones.approved },
  'changes-requested': { glyph: pullRequestGlyphs.reviewChangesRequested, tone: tones.changesRequested },
  commented: { glyph: pullRequestGlyphs.reviewCommented, tone: tones.subtle },
  'pending-request': { glyph: pullRequestGlyphs.reviewRequired, tone: tones.reviewRequired },
}

/** One reviewer's state icon: approved `success`, changes requested `danger`, commented and awaited quiet. */
export const ReviewerStateIcon = <M>(h: Html.H<M>, state: ReviewerState) =>
  LabelledGlyph(h, { ...reviewerStateGlyphs[state], label: reviewerStateLabel(state) }).attr('data-reviewer-state', state)
