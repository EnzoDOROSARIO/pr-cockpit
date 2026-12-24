import { Dialog } from '@effect/ui-kit'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { closeButton, dialogClasses } from '@notrecode/web-plugin/dialog-chrome'
import type { ReviewVerdict } from '../../domain/pull-request-activity.ts'
import { anchorLabel, draftStandingIn } from '../../domain/diff-placement.ts'
import type { DraftStanding } from '../../domain/diff-placement.ts'
import { reviewAnchorKey } from '../../domain/pull-request-review.ts'
import { css } from '../design/css.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { KeptComment, ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf, isTaskRunning, submissionStandingOf, taskOf, verdictInForce } from './pull-request-review-state.ts'
import type { ReviewFacts, SubmissionBlock } from './pull-request-review-state.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import { ReviewTextArea, SUBMIT_REVIEW_DIALOG_ID, TaskProblem } from './review-field-view.ts'
import { MaybeSentNotice, NewCommitsNotice } from './review-notices.ts'

const styles = {
  form: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, margin: 0, minWidth: 0 }),
  verdicts: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, margin: 0, padding: 0, borderWidth: 0 }),
  legend: css.class({ marginBottom: 0.5, padding: 0, fontSize: 'sm', fontWeight: 'medium' }),
  verdict: css.class({ display: 'flex', alignItems: 'flex-start', gap: 1, fontSize: 'sm', cursor: 'pointer' }),
  hint: css.class({ display: 'block', color: 'fg-muted', fontSize: 'xs' }),
  comments: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 1,
    maxHeight: '240px',
    margin: 0,
    padding: 0,
    overflowY: 'auto',
    listStyle: 'none',
    fontSize: 'sm',
  }),
  comment: css.class({ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0 }),
  commentText: css.class({ flex: '1 1 0', minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }),
  place: css.class({ display: 'block', color: 'fg-muted', fontFamily: 'mono', fontSize: 'xs' }),
  warning: css.class({ display: 'block', color: 'warning-ink', fontSize: 'xs' }),
  blocked: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }),
  note: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
}

const verdictTexts: Readonly<Record<ReviewVerdict, { readonly label: string; readonly hint: string }>> = {
  comment: { label: 'Comment', hint: 'Says what you think without deciding.' },
  approve: { label: 'Approve', hint: 'These changes can be merged.' },
  'request-changes': { label: 'Request changes', hint: 'Something must change before the merge. Say what in the summary.' },
}

const standingWarnings: Readonly<Record<Exclude<DraftStanding, 'placed'>, string>> = {
  changed: 'These lines or the ones next to them may have changed since you wrote this.',
  missing: 'The diff no longer shows these lines: remove this comment to submit the review.',
}

const missingSummaryTexts: Readonly<Record<ReviewVerdict, string>> = {
  comment: 'Write a summary, or comment on a line of the diff: this review says nothing yet.',
  approve: 'Write a summary.',
  'request-changes': 'Write a summary that says what must change.',
}

const blockText = (block: SubmissionBlock): string => {
  switch (block._tag) {
    case 'NoVerdict':
      return 'You cannot review this pull request: it is locked, its repository is archived, or your permissions could not be read.'
    case 'DiffReading':
      return 'The diff is still being read: the review can be sent once it is on screen.'
    case 'DiffUnreadable':
      return 'The diff could not be read, so there is nothing to review yet: refresh the pull request.'
    case 'CommitUnknown':
      return 'The commit this diff belongs to is not known: refresh the pull request.'
    case 'MaybeSent':
      return 'Say first whether the review sent earlier is on the forge.'
    case 'UnsavedEdit':
      return `You changed your comment on ${block.anchor.path}, ${anchorLabel(block.anchor)}, without updating it. Update it or cancel the change first.`
    case 'LinesMissing':
      return 'The diff no longer shows the lines of one of your comments: remove that comment first.'
    case 'SummaryTooLong':
      return 'The summary is too long for the forge: shorten it.'
    case 'SummaryMissing':
      return missingSummaryTexts[block.verdict]
  }
}

const BLOCK_ID = 'pull-request-submit-blocked'

/** Why the review cannot be sent yet, beside the button that would send it. */
const SubmissionBlocked = (h: ReviewH, block: SubmissionBlock) =>
  h.div.class(styles.blocked).children(
    h.p.class(styles.note).attr('id', BLOCK_ID).attr('data-pr-submit-blocked', block._tag).children(blockText(block)),
    block._tag === 'UnsavedEdit' &&
      h.button
        .attr('type', 'button')
        .class(buttonClasses.secondarySm)
        .on('click', reviewing(ReviewMessage.ClickedGoToComment({ anchor: block.anchor })))
        .children('Go to the comment'),
  )

const summary: ReviewField = { _tag: 'Summary' }

const KeptCommentRow = (h: ReviewH, comment: KeptComment, standing: DraftStanding) => {
  const place = `${comment.anchor.path}, ${anchorLabel(comment.anchor)}`
  return h.li
    .key(reviewAnchorKey(comment.anchor))
    .class(styles.comment)
    .attr('data-pr-kept-comment', standing)
    .children(
      h.span
        .class(styles.commentText)
        .children(
          h.span.class(styles.place).children(place),
          comment.body,
          standing !== 'placed' && h.span.class(styles.warning).children(standingWarnings[standing]),
        ),
      h.button
        .attr('type', 'button')
        .class(buttonClasses.ghostXs)
        .attr('aria-label', `Remove the comment on ${place}`)
        .on('click', reviewing(ReviewMessage.RemovedKeptComment({ anchor: comment.anchor })))
        .children('Remove'),
    )
}

export const SubmitReviewDialog = (h: ReviewH, options: { readonly context: ReviewContext; readonly facts: ReviewFacts }) => {
  const { facts } = options
  const { review, permissions } = options.context
  const verdict = verdictInForce(review, facts.verdicts)
  const task = taskOf(review, 'summary')
  const running = isTaskRunning(task)
  const { comments } = review.drafts
  const keptKeys = new Set(comments.map(({ anchor }) => reviewAnchorKey(anchor)))
  const unfinished = review.drafts.texts.filter(
    ({ field, text }) => field._tag === 'Line' && text.trim() !== '' && !keptKeys.has(reviewAnchorKey(field.anchor)),
  ).length
  const standing = submissionStandingOf(review, facts)
  const { diff } = facts
  const newCommits = facts.newCommits === 'none' && task?.failure?._tag === 'HeadMoved' ? 'waiting' : facts.newCommits
  const close = reviewing(ReviewMessage.ClosedDialog())
  return Dialog(h, {
    key: 'pull-request-submit-review',
    props: { open: true, id: SUBMIT_REVIEW_DIALOG_ID },
    onEmit: { RequestedOpen: () => undefined, RequestedClose: () => close, Settled: () => undefined },
    view: kitDialog =>
      h.div.attr('data-pr-submit-review', '').children(
        kitDialog.portal(h.dialog)?.children(
          kitDialog.backdrop(h.div.class(dialogClasses.backdrop)),
          kitDialog.viewport(h.div.class(dialogClasses.layer)).children(
            kitDialog.popup(h.div.class(dialogClasses.sheet)).children(
              h.div
                .class(dialogClasses.head)
                .children(kitDialog.title(h.h2.class(dialogClasses.title)).children('Submit review'), closeButton(h, { onPress: close })),
              h.form
                .class(styles.form)
                .attr('novalidate', '')
                .on('submit', () => reviewing(ReviewMessage.SubmittedField({ field: summary })))
                .children(
                  h.fieldset.class(styles.verdicts).children(
                    h.legend.class(styles.legend).children('Verdict'),
                    facts.verdicts.map(offered =>
                      h.label
                        .key(offered)
                        .class(styles.verdict)
                        .children(
                          h.input
                            .attr('type', 'radio')
                            .attr('name', 'pull-request-review-verdict')
                            .attr('value', offered)
                            .checked(offered === verdict)
                            .on('change', () => reviewing(ReviewMessage.PickedVerdict({ verdict: offered }))),
                          h.span.children(verdictTexts[offered].label, h.span.class(styles.hint).children(verdictTexts[offered].hint)),
                        ),
                    ),
                  ),
                  verdict === 'approve' &&
                    !permissions.approvalCounts &&
                    h.p
                      .class(styles.note)
                      .attr('data-pr-approval-advisory', '')
                      .children('Your approval does not count toward the reviews this repository requires: you have no write access to it.'),
                  ReviewTextArea(h, {
                    field: summary,
                    text: fieldTextOf(review, summary) ?? '',
                    label: 'Review summary',
                    placeholder: verdict === 'approve' || (verdict === 'comment' && comments.length > 0) ? 'Summary (optional)' : 'Summarize your review',
                    closes: false,
                    context: options.context,
                  }),
                  comments.length > 0 &&
                    h.ul
                      .class(styles.comments)
                      .attr('aria-label', 'Comments sent with this review')
                      .children(comments.map(comment => KeptCommentRow(h, comment, diff._tag === 'Read' ? draftStandingIn(diff.files, comment) : 'placed'))),
                  unfinished > 0 &&
                    h.p
                      .class(styles.note)
                      .attr('data-pr-unfinished-comments', String(unfinished))
                      .children(
                        unfinished === 1
                          ? 'One comment is still being written in the diff: it stays there.'
                          : `${unfinished} comments are still being written in the diff: they stay there.`,
                      ),
                  TaskProblem(h, task),
                  newCommits !== 'none' && NewCommitsNotice(h, newCommits),
                  MaybeSentNotice(h, options.context, 'summary'),
                  !running && standing._tag === 'Blocked' && SubmissionBlocked(h, standing.block),
                  h.div.class(dialogClasses.actions).children(
                    h.button.attr('type', 'button').class(buttonClasses.secondarySm).on('click', close).children('Cancel'),
                    h.button
                      .attr('type', 'submit')
                      .class(buttonClasses.primarySm)
                      .attr('aria-busy', String(running))
                      .attr('aria-describedby', !running && standing._tag === 'Blocked' ? BLOCK_ID : undefined)
                      .disabled(running || standing._tag === 'Blocked')
                      .children(running ? 'Submitting…' : 'Submit review'),
                  ),
                ),
            ),
          ),
        ),
      ),
  })
}
