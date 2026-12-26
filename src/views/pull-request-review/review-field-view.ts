import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { COMMENT_MAX_LENGTH, isCommentBody } from '../../domain/pull-request-review.ts'
import { css } from '../design/css.ts'
import { reviewFieldKey, ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { isTaskRunning, taskOf, unansweredWriteOf } from './pull-request-review-state.ts'
import type { ReviewTask } from './pull-request-review-state.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import type { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { MaybeSentNotice } from './review-notices.ts'

export const SUBMIT_REVIEW_DIALOG_ID = 'pull-request-submit-review'

export const ReviewFieldRef = Html.ref('ReviewField', 'textarea')
export const LineAboveRef = Html.ref('LineAbove', 'button')
export const LineBelowRef = Html.ref('LineBelow', 'button')

const styles = {
  card: css.class({
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border-strong',
    borderRadius: 'lg',
    backgroundColor: 'bg-raised',
    '&:has(textarea:focus)': { borderColor: 'focus', boxShadow: '0 0 0 1px var(--notre-color-focus)' },
    '&[data-pr-review-failed]': { borderColor: 'danger' },
    '&[data-pr-review-failed]:has(textarea:focus)': { borderColor: 'danger' },
  }),
  form: css.class({ display: 'flex', flexDirection: 'column', margin: 0, minWidth: 0 }),
  summaryFrame: css.class({ display: 'flex', flexDirection: 'column', minWidth: 0 }),
  header: css.class({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 0.75,
    minWidth: 0,
    minHeight: '32px',
    paddingTop: 0.5,
    paddingRight: 0.75,
    paddingBottom: 0,
    paddingLeft: 1.5,
  }),
  headerLabel: css.class({ fontSize: 'xs', fontWeight: 'medium', color: 'fg-muted', fontVariantNumeric: 'tabular-nums' }),
  headerLabelAccent: css.class({ color: 'accent-ink' }),
  headerActions: css.class({ display: 'flex', alignItems: 'center', gap: 0.25, flex: 'none' }),
  chooseToggle: css.class({
    '&[aria-pressed="true"]': { backgroundColor: 'accent-subtle', color: 'accent-ink' },
    transitionProperty: 'background-color',
    transitionDuration: 'fast',
    transitionTimingFunction: 'hover',
    _motionReduce: { transitionProperty: 'none' },
  }),
  textarea: css.class({
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    paddingTop: 0.5,
    paddingRight: 1.5,
    paddingBottom: 1,
    paddingLeft: 1.5,
    borderWidth: '0',
    outline: 'none',
    backgroundColor: 'transparent',
    color: 'fg',
    fontFamily: 'sans',
    fontSize: 'sm',
    lineHeight: 'tight',
    minHeight: '64px',
    maxHeight: '320px',
    overflowY: 'auto',
    fieldSizing: 'content',
    resize: 'none',
    phone: { fontSize: 'field' },
    noFieldSizing: { resize: 'vertical' },
  }),
  middle: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0, paddingInline: 1.5, paddingBottom: 0.75 }),
  feedback: css.class({ minWidth: 0, paddingInline: 1.5, paddingBottom: 0.75 }),
  footer: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, minWidth: 0, padding: 0.75, paddingInlineStart: 1.5 }),
  footerEnd: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, marginInlineStart: 'auto' }),
  problem: css.class({ margin: 0, color: 'danger-ink', fontSize: 'sm', overflowWrap: 'anywhere' }),
}

export const TaskProblem = (h: ReviewH, task: ReviewTask | null, refusalNamesLoaded: boolean = false) => {
  const failure = task?.failure ?? null
  if (failure === null) {
    return null
  }
  return h.p
    .class(styles.problem)
    .attr('role', 'alert')
    .attr('data-pr-review-problem', task?.key)
    .children(
      failure._tag === 'HeadMoved'
        ? task?.key === 'summary' && refusalNamesLoaded
          ? 'This review was not sent: new commits arrived while it was being sent. They are loaded now: read them, then submit again.'
          : 'New commits were pushed since you read this diff.'
        : failure.message,
    )
}

export const ReviewTextArea = (
  h: ReviewH,
  options: {
    readonly field: ReviewField
    readonly text: string
    readonly label: string
    readonly placeholder: string
    readonly closes: boolean
    readonly context: ReviewContext
    readonly framed?: boolean
    readonly finalFocusOnClose?: string | null
  },
) => {
  const { field, text } = options
  const area = h.textarea
    .class(styles.textarea)
    .ref(ReviewFieldRef.at(reviewFieldKey(field)))
    .attr('aria-label', options.label)
    // The dialog's own way to name what takes the focus once it is gone: without it, its trigger would.
    .attr(
      'data-final-focus',
      options.finalFocusOnClose ?? (options.context.review.fieldToFocusOnClose === reviewFieldKey(field) ? SUBMIT_REVIEW_DIALOG_ID : undefined),
    )
    .attr('placeholder', options.placeholder)
    .attr('rows', '3')
    .attr('maxlength', String(COMMENT_MAX_LENGTH))
    .value(text)
    .on('input', ({ value }) => reviewing(ReviewMessage.TypedText({ field, text: value })))
    .on('keydown', ({ key, ctrl, meta, composing, repeat }) => {
      if (composing || repeat) {
        return undefined
      }
      if (key === 'Enter' && (ctrl || meta)) {
        return reviewing(ReviewMessage.SubmittedField({ field }))
      }
      if (key === 'Escape' && options.closes) {
        return options.context.review.choosingLines === null
          ? text.trim() === ''
            ? reviewing(ReviewMessage.ClosedField({ field }))
            : undefined
          : reviewing(ReviewMessage.CancelledChooseLines())
      }
      return undefined
    })
  return options.framed === false ? area : h.div.class(`${styles.card} ${styles.summaryFrame}`).children(area)
}

export interface ReviewFieldHeader {
  readonly label: string
  readonly accent?: boolean
  readonly chooseLines?: { readonly pressed: boolean; readonly onPress: PullRequestDetailPanelMessage }
  readonly controls?: View.Input<PullRequestDetailPanelMessage>
}

export interface ReviewFieldFormOptions {
  readonly field: ReviewField
  readonly context: ReviewContext
  readonly text: string
  readonly label: string
  readonly placeholder: string
  readonly submit: string
  readonly submitting: string
  readonly closes: boolean
  readonly header?: ReviewFieldHeader
  readonly footerStart?: View.Input<PullRequestDetailPanelMessage> | null
  readonly feedback?: View.Input<PullRequestDetailPanelMessage> | null
}

export const ReviewFieldForm = (h: ReviewH, options: ReviewFieldFormOptions) => {
  const { field, text } = options
  const key = reviewFieldKey(field)
  const { context } = options
  const task = taskOf(context.review, key)
  const running = isTaskRunning(task)
  const failed = task !== null && task.failure !== null
  const hasMiddle = failed || unansweredWriteOf(context.review, key) !== null
  const { header } = options
  return h.form
    .class(`${styles.card} ${styles.form}`)
    .attr('novalidate', '')
    .attr('data-pr-review-form', field._tag)
    .attr('data-pr-review-failed', failed ? '' : undefined)
    .attr('aria-busy', String(running))
    .on('submit', () => reviewing(ReviewMessage.SubmittedField({ field })))
    .children(
      header !== undefined &&
        h.div.class(styles.header).children(
          h.span
            .class(`${styles.headerLabel} ${header.accent === true ? styles.headerLabelAccent : ''}`)
            .attr('data-pr-review-label', '')
            .children(header.label),
          h.div
            .class(styles.headerActions)
            .children(
              header.chooseLines !== undefined &&
                h.button
                  .attr('type', 'button')
                  .class(`${buttonClasses.ghostXs} ${phoneTargets} ${styles.chooseToggle}`)
                  .attr('aria-pressed', String(header.chooseLines.pressed))
                  .on('click', header.chooseLines.onPress)
                  .children('Choose lines'),
              header.controls,
            ),
        ),
      ReviewTextArea(h, { ...options, framed: false }),
      hasMiddle && h.div.class(styles.middle).children(TaskProblem(h, task), MaybeSentNotice(h, context, key)),
      options.feedback !== undefined && options.feedback !== null && h.div.class(styles.feedback).children(options.feedback),
      h.div.class(styles.footer).children(
        options.footerStart !== undefined && options.footerStart !== null && options.footerStart,
        h.div.class(styles.footerEnd).children(
          options.closes &&
            h.button
              .attr('type', 'button')
              .class(`${buttonClasses.ghostSm} ${phoneTargets}`)
              .on('click', reviewing(ReviewMessage.ClosedField({ field })))
              .children('Cancel'),
          h.button
            .attr('type', 'submit')
            .class(`${buttonClasses.primarySm} ${phoneTargets}`)
            .attr('aria-busy', String(running))
            .disabled(running || !isCommentBody(text) || unansweredWriteOf(context.review, key) !== null)
            .children(running ? options.submitting : options.submit),
        ),
      ),
    )
}
