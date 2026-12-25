import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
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

const styles = {
  form: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, margin: 0, minWidth: 0 }),
  textarea: css.class({
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    paddingBlock: 0.75,
    paddingInline: 1,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border-strong',
    borderRadius: 'md',
    backgroundColor: 'bg',
    color: 'fg',
    fontFamily: 'sans',
    fontSize: 'sm',
    lineHeight: 'tight',
    resize: 'vertical',
    phone: { fontSize: 'lg' },
  }),
  actions: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }),
  about: css.class({ color: 'fg-muted', fontSize: 'sm' }),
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
  },
) => {
  const { field, text } = options
  return (
    h.textarea
      .class(styles.textarea)
      .ref(ReviewFieldRef.at(reviewFieldKey(field)))
      .attr('aria-label', options.label)
      // The dialog's own way to name what takes the focus once it is gone: without it, its trigger would.
      .attr('data-final-focus', options.context.review.fieldToFocusOnClose === reviewFieldKey(field) ? SUBMIT_REVIEW_DIALOG_ID : undefined)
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
        return key === 'Escape' && options.closes && text.trim() === '' ? reviewing(ReviewMessage.ClosedField({ field })) : undefined
      })
  )
}

export interface ReviewFieldFormOptions {
  readonly field: ReviewField
  readonly context: ReviewContext
  readonly text: string
  readonly label: string
  readonly placeholder: string
  readonly submit: string
  readonly submitting: string
  readonly about?: string
  readonly closes: boolean
  readonly extra?: View.Input<PullRequestDetailPanelMessage>
}

export const ReviewFieldForm = (h: ReviewH, options: ReviewFieldFormOptions) => {
  const { field, text } = options
  const key = reviewFieldKey(field)
  const { context } = options
  const task = taskOf(context.review, key)
  const running = isTaskRunning(task)
  return h.form
    .class(styles.form)
    .attr('novalidate', '')
    .attr('data-pr-review-form', field._tag)
    .on('submit', () => reviewing(ReviewMessage.SubmittedField({ field })))
    .children(
      ReviewTextArea(h, options),
      TaskProblem(h, task),
      MaybeSentNotice(h, context, key),
      options.extra,
      h.div.class(styles.actions).children(
        h.button
          .attr('type', 'submit')
          .class(buttonClasses.primarySm)
          .attr('aria-busy', String(running))
          .disabled(running || !isCommentBody(text) || unansweredWriteOf(context.review, key) !== null)
          .children(running ? options.submitting : options.submit),
        options.closes &&
          h.button
            .attr('type', 'button')
            .class(buttonClasses.ghostSm)
            .on('click', reviewing(ReviewMessage.ClosedField({ field })))
            .children('Cancel'),
        options.about !== undefined && h.span.class(styles.about).children(options.about),
      ),
    )
}
