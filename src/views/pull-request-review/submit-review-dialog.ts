import { Dialog } from '@effect/ui-kit'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { closeButton, dialogClasses } from '@notrecode/web-plugin/dialog-chrome'
import type { ReviewVerdict } from '../../domain/pull-request-activity.ts'
import { anchorLabel, draftStandingIn } from '../../domain/diff-placement.ts'
import { reviewAnchorKey } from '../../domain/pull-request-review.ts'
import { oneCommitCoverageTextOf } from '../pull-request-commits/commits-state.ts'
import { css } from '../design/css.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { KeptComment, ReviewField } from './pull-request-review-message.ts'
import {
  fieldTextOf,
  isTaskRunning,
  loadedHeadShaOf,
  newCommitsOfReview,
  refusalNamesLoadedCommit,
  submissionStandingOf,
  taskOf,
  verdictInForce,
} from './pull-request-review-state.ts'
import { FILE_NOT_LISTED_SENTENCE } from './pull-request-review-state.ts'
import type { ReviewFacts, ShownDraftStanding, SubmissionBlock, SubmissionStanding } from './pull-request-review-state.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import { ReviewTextArea, SUBMIT_REVIEW_DIALOG_ID, TaskProblem } from './review-field-view.ts'
import { DraftStorageNotices, MaybeSentNotice, NewCommitsNotice } from './review-notices.ts'
import { APPROVAL_DOES_NOT_COUNT_TEXT } from './quick-approval.ts'

const styles = {
  form: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, margin: 0, minWidth: 0 }),
  verdicts: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, margin: 0, padding: 0, borderWidth: 0, minWidth: 0 }),
  legend: css.class({ marginBottom: 0.5, padding: 0, color: 'fg-muted', fontSize: 'xs', fontWeight: 'medium' }),
  verdictRow: css.class({
    display: 'flex',
    alignItems: 'stretch',
    gap: 0.5,
    minWidth: 0,
    '@media (max-width: 479px)': { flexDirection: 'column' },
  }),
  verdictTile: css.class({
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    flex: '1 1 0',
    gap: 0.25,
    minWidth: 0,
    paddingBlock: 1,
    paddingInline: 1.25,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border-strong',
    borderRadius: 'md',
    backgroundColor: 'bg-raised',
    color: 'fg',
    fontFamily: 'sans',
    fontSize: 'sm',
    cursor: 'pointer',
    transitionProperty: 'background-color, opacity',
    transitionDuration: 'fast',
    transitionTimingFunction: 'out',
    '&:not(:has(input:checked)):hover': { backgroundColor: 'bg-hover' },
    '&:has(input:checked)': { borderColor: 'accent', backgroundColor: 'accent-subtle' },
    '&:has(input:checked) [data-pr-verdict-label]': { color: 'accent-ink' },
    '&:has(:focus-visible)': { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '1px' },
    '@media (prefers-reduced-motion: reduce)': { transitionProperty: 'none' },
    '@media (max-width: 479px)': { flex: 'none' },
  }),
  verdictRadio: css.class({
    position: 'absolute',
    width: '1px',
    height: '1px',
    margin: 0,
    padding: 0,
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
    borderWidth: 0,
  }),
  verdictLabel: css.class({ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: 'sm', fontWeight: 'medium', lineHeight: 'snug' }),
  commentsBlock: css.class({ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }),
  commentsHeading: css.class({ margin: 0, color: 'fg-muted', fontSize: 'xs', fontWeight: 'medium' }),
  comments: css.class({
    display: 'flex',
    flexDirection: 'column',
    maxHeight: '240px',
    margin: 0,
    padding: 0,
    overflowY: 'auto',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    listStyle: 'none',
    fontSize: 'sm',
    '& > li + li': { borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'border' },
  }),
  comment: css.class({
    display: 'flex',
    alignItems: 'flex-start',
    gap: 0.75,
    minWidth: 0,
    paddingBlock: 1,
    paddingInlineStart: 1.5,
    paddingInlineEnd: 0.75,
  }),
  commentBody: css.class({ display: 'flex', flexDirection: 'column', gap: 0.25, flex: '1 1 0', minWidth: 0 }),
  commentText: css.class({ display: 'block', minWidth: 0, color: 'fg', fontSize: 'sm', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }),
  place: css.class({ display: 'block', color: 'fg-muted', fontSize: 'xs', overflowWrap: 'anywhere' }),
  path: css.class({ fontFamily: 'mono' }),
  range: css.class({ fontFamily: 'sans' }),
  warning: css.class({ margin: 0, color: 'warning-ink', fontSize: 'xs', overflowWrap: 'anywhere' }),
  blocked: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, minWidth: 0 }),
  empty: css.class({ display: 'none' }),
  status: css.class({ margin: 0, minWidth: 0, color: 'fg-muted', fontSize: 'xs', overflowWrap: 'anywhere' }),
  statusBlocked: css.class({ margin: 0, minWidth: 0, color: 'fg', fontSize: 'xs', overflowWrap: 'anywhere' }),
  note: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
  submit: css.class({ phone: { width: '100%' } }),
}

const verdictTexts: Readonly<Record<ReviewVerdict, { readonly label: string; readonly hint: string }>> = {
  comment: { label: 'Comment', hint: 'Says what you think without deciding.' },
  approve: { label: 'Approve', hint: 'These changes can be merged.' },
  'request-changes': { label: 'Request changes', hint: 'Something must change before the merge. Say what in the summary.' },
}

const standingWarnings: Readonly<Record<Exclude<ShownDraftStanding, 'placed'>, string>> = {
  changed: 'These lines or the ones next to them may have changed since you wrote this.',
  missing: 'The diff no longer shows these lines: remove this comment to submit the review.',
  'not-loaded': 'This comment is on a file not among the files loaded so far: load more files to check it.',
  'not-listed': FILE_NOT_LISTED_SENTENCE,
}

const missingSummaryTexts: Readonly<Record<ReviewVerdict, string>> = {
  comment: 'Write a summary, or comment on a line of the diff: this review says nothing yet.',
  approve: 'Write a summary.',
  'request-changes': 'Write a summary that says what must change.',
}

const blockText = (block: SubmissionBlock, diffFailure: string | null): string => {
  switch (block._tag) {
    case 'NoVerdict':
      return 'You cannot review this pull request: it is locked, its repository is archived, or your permissions could not be read.'
    case 'VerdictToPick':
      return 'Your last review was settled in another panel: pick a verdict for this one.'
    case 'DiffReading':
      return 'The diff is still being read: the review can be sent once it is on screen.'
    case 'DiffUnreadable':
      return `The diff could not be read (${diffFailure ?? 'it is not loaded'}), so there is nothing to review yet: refresh the pull request.`
    case 'CommitUnknown':
      return 'The commit this diff belongs to is not known: refresh the pull request.'
    case 'OtherCommit':
      return block.newer === 'page'
        ? `The diff loaded here is on commit ${block.diffHeadSha.slice(0, 7)}, older than ${block.pageHeadSha.slice(0, 7)}, the newest commit. Load the new commits first.`
        : block.newer === 'other'
          ? `The diff loaded here is on commit ${block.diffHeadSha.slice(0, 7)}, and newer commits were pushed. Load them first.`
          : `This pull request changed while you were reading it: the review would be on commit ${block.diffHeadSha.slice(0, 7)}, not on ${block.pageHeadSha.slice(0, 7)}. Look at the changes first, or review commit ${block.diffHeadSha.slice(0, 7)}.`
    case 'MaybeSent':
      return 'Say first whether the review sent earlier is on the forge.'
    case 'UnsavedEdit':
      return `You changed your comment on ${block.anchor.path}, ${anchorLabel(block.anchor)}, without updating it. Update it or cancel the change first.`
    case 'LinesMissing':
      return 'The diff no longer shows the lines of one of your comments: remove that comment first.'
    case 'LinesNotLoaded':
      return 'A comment is on a file not among the files loaded so far: load more files to check it before sending the review.'
    case 'FileNotListed':
      return FILE_NOT_LISTED_SENTENCE
    case 'SummaryTooLong':
      return 'The summary is too long for the forge: shorten it.'
    case 'SummaryMissing':
      return missingSummaryTexts[block.verdict]
  }
}

const BLOCK_ID = 'pull-request-submit-blocked'

const SubmissionStatus = (
  h: ReviewH,
  options: {
    readonly running: boolean
    readonly standing: SubmissionStanding
    readonly diffFailure: string | null
    readonly coverageText: string | null
  },
) => {
  const { running, standing, diffFailure, coverageText } = options
  const block = !running && standing._tag === 'Blocked' ? standing.block : null
  const commit = !running && standing._tag === 'Ready' ? standing.submission.expectedHeadSha : null
  const text =
    block !== null
      ? blockText(block, diffFailure)
      : commit !== null
        ? `This review goes to commit ${commit.slice(0, 7)}.${coverageText === null ? '' : ` ${coverageText}`}`
        : ''
  return h.div.class(text === '' ? styles.empty : styles.blocked).children(
    h.p
      .class(block === null ? styles.status : styles.statusBlocked)
      .attr('id', BLOCK_ID)
      .attr('role', 'status')
      .attr('data-pr-submit-blocked', block === null ? undefined : block._tag)
      .attr('data-pr-submit-commit', commit === null ? undefined : '')
      .children(text),
    block !== null &&
      block._tag === 'UnsavedEdit' &&
      h.button
        .attr('type', 'button')
        .class(buttonClasses.secondarySm)
        .on('click', reviewing(ReviewMessage.ClickedGoToComment({ anchor: block.anchor })))
        .children('Go to the comment'),
    block !== null &&
      block._tag === 'OtherCommit' &&
      block.newer === 'none' &&
      h.button.attr('type', 'button').class(buttonClasses.secondarySm).on('click', reviewing(ReviewMessage.ClickedSeeChanges())).children('See the changes'),
    block !== null &&
      block._tag === 'OtherCommit' &&
      block.newer === 'none' &&
      h.button
        .attr('type', 'button')
        .class(buttonClasses.secondarySm)
        .on('click', reviewing(ReviewMessage.ClickedReviewOtherCommit()))
        .children(`Review ${block.diffHeadSha.slice(0, 7)}`),
  )
}

const summary: ReviewField = { _tag: 'Summary' }

const KeptCommentRow = (h: ReviewH, comment: KeptComment, standing: ShownDraftStanding) => {
  const place = `${comment.anchor.path}, ${anchorLabel(comment.anchor)}`
  return h.li
    .key(reviewAnchorKey(comment.anchor))
    .class(styles.comment)
    .attr('data-pr-kept-comment', standing)
    .children(
      h.span
        .class(styles.commentBody)
        .children(
          h.span
            .class(styles.place)
            .children(h.span.class(styles.path).children(comment.anchor.path), h.span.class(styles.range).children(`, ${anchorLabel(comment.anchor)}`)),
          h.span.class(styles.commentText).children(comment.body),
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
  const { newCommits } = newCommitsOfReview(review, facts)
  const loadFailure =
    !running &&
    newCommits !== 'loading' &&
    (newCommits === 'waiting' || (standing._tag === 'Blocked' && standing.block._tag === 'OtherCommit')) &&
    options.context.loadFailure !== null
      ? options.context.loadFailure
      : null
  const close = reviewing(ReviewMessage.ClosedDialog())
  const commentsHeading = `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'} in this review`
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
                .class(`${styles.form} ${phoneTargets}`)
                .attr('novalidate', '')
                .on('submit', () => reviewing(ReviewMessage.SubmittedField({ field: summary })))
                .children(
                  h.fieldset.class(styles.verdicts).children(
                    h.legend.class(styles.legend).children('Verdict'),
                    h.div.class(styles.verdictRow).children(
                      facts.verdicts.map(offered => {
                        const text = verdictTexts[offered]
                        return h.label
                          .key(offered)
                          .class(styles.verdictTile)
                          .children(
                            h.input
                              .attr('type', 'radio')
                              .attr('name', 'pull-request-review-verdict')
                              .attr('value', offered)
                              .class(styles.verdictRadio)
                              .checked(offered === verdict)
                              .on('change', () => reviewing(ReviewMessage.PickedVerdict({ verdict: offered }))),
                            h.span.attr('data-pr-verdict-label', '').class(styles.verdictLabel).children(text.label),
                            h.span.class(buttonClasses.choiceHint).children(text.hint),
                          )
                      }),
                    ),
                  ),
                  verdict === 'approve' &&
                    !permissions.approvalCounts &&
                    h.p.class(styles.note).attr('data-pr-approval-advisory', '').children(APPROVAL_DOES_NOT_COUNT_TEXT),
                  ReviewTextArea(h, {
                    field: summary,
                    text: fieldTextOf(review, summary) ?? '',
                    label: 'Review summary',
                    placeholder: verdict === 'approve' || (verdict === 'comment' && comments.length > 0) ? 'Summary (optional)' : 'Summarize your review',
                    closes: false,
                    context: options.context,
                  }),
                  comments.length > 0 &&
                    h.div.class(styles.commentsBlock).children(
                      h.h3.class(styles.commentsHeading).children(commentsHeading),
                      h.ul
                        .class(styles.comments)
                        .attr('aria-label', commentsHeading)
                        .children(
                          comments.map(comment =>
                            KeptCommentRow(
                              h,
                              comment,
                              diff._tag === 'Read'
                                ? diff.files.some(file => file.path === comment.anchor.path)
                                  ? draftStandingIn(diff.files, comment)
                                  : facts.filesTruncated === true
                                    ? facts.filesAtLimit
                                      ? 'not-listed'
                                      : 'not-loaded'
                                    : 'missing'
                                : 'placed',
                            ),
                          ),
                        ),
                    ),
                  unfinished > 0 &&
                    h.p
                      .class(styles.note)
                      .attr('data-pr-unfinished-comments', String(unfinished))
                      .children(
                        unfinished === 1
                          ? 'One comment is still being written in the diff: it stays there.'
                          : `${unfinished} comments are still being written in the diff: they stay there.`,
                      ),
                  TaskProblem(h, task, refusalNamesLoadedCommit(task?.failure ?? null, loadedHeadShaOf(facts))),
                  newCommits !== 'none' && NewCommitsNotice(h, newCommits),
                  loadFailure !== null &&
                    h.p
                      .class(styles.warning)
                      .attr('role', 'status')
                      .attr('data-pr-load-failure', '')
                      .children(`The new commits could not be loaded: ${loadFailure}`),
                  MaybeSentNotice(h, options.context, 'summary'),
                  DraftStorageNotices(h, review),
                  SubmissionStatus(h, {
                    running,
                    standing,
                    diffFailure: options.context.diffFailure,
                    coverageText: oneCommitCoverageTextOf(options.context.shownDiff),
                  }),
                  h.div.class(dialogClasses.actions).children(
                    h.button.attr('type', 'button').class(buttonClasses.ghostSm).on('click', close).children('Cancel'),
                    h.button
                      .attr('type', 'submit')
                      .class(`${buttonClasses.primarySm} ${styles.submit}`)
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
