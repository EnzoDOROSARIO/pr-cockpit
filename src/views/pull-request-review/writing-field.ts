import { Html } from '@effect/ui/html'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { Schema } from 'effect'
import { COMMENT_MAX_LENGTH } from '../../domain/pull-request-review.ts'
import { PullRequestTarget as PullRequestTargetSchema } from '../../domain/pull-request-target.ts'
import { Markdown, parseMarkdown } from '../components/markdown.ts'
import { remarkLinkMessageFor } from '../pull-request-detail/remark-link-press.ts'
import { css } from '../design/css.ts'
import { ReviewField, ReviewMessage, reviewFieldKey } from './pull-request-review-message.ts'
import { reviewing } from './review-context.ts'
import type { ReviewH } from './review-context.ts'
import type { WritingMode } from './writing-state.ts'

export const ReviewFieldRef = Html.ref('ReviewField', 'textarea')
const WritingTabRef = Html.ref('WritingTab', 'button')

export const writingTabRefAt = (field: ReviewField, mode: WritingMode) => WritingTabRef.at(`${reviewFieldKey(field)}:${mode}`)

const styles = {
  root: css.class({ display: 'flex', flexDirection: 'column', minWidth: 0 }),
  tabsRow: css.class({ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, paddingInline: 1.5, paddingTop: 0.75, paddingBottom: 0.5 }),
  tabs: css.class({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.25,
    padding: 0.25,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    backgroundColor: 'bg-muted',
  }),
  tab: css.class({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '24px',
    paddingInline: 0.75,
    paddingBlock: 0.25,
    borderWidth: '0',
    borderRadius: 'sm',
    backgroundColor: 'transparent',
    color: 'fg-muted',
    fontFamily: 'sans',
    fontSize: 'xs',
    fontWeight: 'medium',
    cursor: 'pointer',
    transitionProperty: 'background-color, color',
    transitionDuration: 'fast',
    transitionTimingFunction: 'hover',
    '&:hover': { color: 'fg' },
    '&[aria-selected="true"]': { backgroundColor: 'bg-raised', color: 'fg', boxShadow: '0 1px 2px rgb(0 0 0 / 0.12)' },
    _focusVisible: { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '1px' },
    _motionReduce: { transitionProperty: 'none' },
    phone: { minHeight: '44px', paddingInline: 1 },
  }),
  stack: css.class({ display: 'grid', minWidth: 0 }),
  panel: css.class({ gridArea: '1 / 1', minWidth: 0 }),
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
  textareaHidden: css.class({ opacity: 0, pointerEvents: 'none' }),
  preview: css.class({
    minWidth: 0,
    boxSizing: 'border-box',
    paddingTop: 0.5,
    paddingRight: 1.5,
    paddingBottom: 1,
    paddingLeft: 1.5,
    backgroundColor: 'bg-raised',
    color: 'fg',
    fontSize: 'sm',
    lineHeight: 'base',
    overflowWrap: 'anywhere',
    maxHeight: '320px',
    overflowY: 'auto',
    phone: { fontSize: 'field' },
  }),
  previewEmpty: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
}

export const WritingFieldProps = Schema.Struct({
  field: ReviewField,
  text: Schema.String,
  label: Schema.String,
  placeholder: Schema.String,
  closes: Schema.Boolean,
  choosingLines: Schema.Boolean,
  pullRequestUrl: Schema.String,
  pullRequest: PullRequestTargetSchema,
  mode: Schema.Literals(['write', 'preview']),
  finalFocus: Schema.NullOr(Schema.String),
})
export type WritingFieldProps = typeof WritingFieldProps.Type

export const WritingFieldSurface = (h: ReviewH, props: WritingFieldProps) => {
  const key = reviewFieldKey(props.field)
  const base = `${props.pullRequest.host}-${props.pullRequest.repository}-${props.pullRequest.number}-${key}`.replaceAll(/[^A-Za-z0-9_-]+/gu, '-')
  const ids = {
    writeTab: `${base}-write-tab`,
    previewTab: `${base}-preview-tab`,
    writePanel: `${base}-write-panel`,
    previewPanel: `${base}-preview-panel`,
  }
  const fieldKeyboardAction = (key: string, ctrl: boolean, meta: boolean): ReviewMessage | undefined => {
    if (key === 'Enter' && (ctrl || meta)) {
      return ReviewMessage.SubmittedField({ field: props.field })
    }
    if (key === 'Escape' && props.closes) {
      return props.choosingLines
        ? ReviewMessage.CancelledChooseLines()
        : props.text.trim() === ''
          ? ReviewMessage.ClosedField({ field: props.field })
          : undefined
    }
    return undefined
  }
  const tab = (which: WritingMode, id: string, panelId: string, label: string) =>
    h.button
      .key(`tab:${which}`)
      .attr('type', 'button')
      .attr('role', 'tab')
      .attr('id', id)
      .attr('aria-selected', String(props.mode === which))
      .attr('aria-controls', panelId)
      .attr('tabIndex', props.mode === which ? '0' : '-1')
      .ref(writingTabRefAt(props.field, which))
      .class(`${styles.tab} ${phoneTargets}`)
      .on('click', ({ pointerType }) => reviewing(ReviewMessage.SelectedWritingMode({ field: props.field, mode: which, focusTextarea: pointerType !== '' })))
      .on(
        'keydown',
        ({ key, ctrl, meta, composing, repeat }) => {
          if (composing || repeat) {
            return undefined
          }
          if (key === 'ArrowRight' || key === 'ArrowLeft') {
            return reviewing(ReviewMessage.MovedWritingTab({ field: props.field, mode: which === 'write' ? 'preview' : 'write' }))
          }
          if (key === 'Home') {
            return reviewing(ReviewMessage.MovedWritingTab({ field: props.field, mode: 'write' }))
          }
          if (key === 'End') {
            return reviewing(ReviewMessage.MovedWritingTab({ field: props.field, mode: 'preview' }))
          }
          const action = fieldKeyboardAction(key, ctrl, meta)
          return action === undefined ? undefined : reviewing(action)
        },
        { preventDefault: true },
      )
      .children(label)
  const textarea = h.textarea
    .class(`${styles.textarea} ${props.mode === 'preview' ? styles.textareaHidden : ''}`)
    .ref(ReviewFieldRef.at(key))
    .attr('aria-label', props.label)
    .attr('data-final-focus', props.finalFocus ?? undefined)
    .attr('placeholder', props.placeholder)
    .attr('rows', '3')
    .attr('maxlength', String(COMMENT_MAX_LENGTH))
    .attr('tabIndex', props.mode === 'preview' ? '-1' : undefined)
    .attr('aria-hidden', props.mode === 'preview' ? 'true' : undefined)
    .value(props.text)
    .on('input', payload => reviewing(ReviewMessage.TypedText({ field: props.field, text: payload.value })))
    .on('keydown', payload => {
      if (payload.composing || payload.repeat) {
        return undefined
      }
      const action = fieldKeyboardAction(payload.key, payload.ctrl, payload.meta)
      if (action !== undefined) {
        return reviewing(action)
      }
      return undefined
    })
    .on('focus', () => reviewing(ReviewMessage.WritingFocused({ field: props.field })))
  const previewBody =
    props.text.trim() === ''
      ? h.p.class(styles.previewEmpty).children('Nothing to preview')
      : Markdown(h, {
          document: parseMarkdown(props.text),
          baseUrl: props.pullRequestUrl,
          pullRequest: props.pullRequest,
          imageText: { _tag: 'Unsent' },
          ...(props.field._tag === 'Summary' ? null : { onRemarkLink: (address: string) => remarkLinkMessageFor(address, props.pullRequest) }),
        })
  return h.div
    .key(`writing:${key}`)
    .class(styles.root)
    .children(
      h.div.class(styles.tabsRow).children(
        h.div
          .class(styles.tabs)
          .attr('role', 'tablist')
          .attr('aria-label', `${props.label} writing mode`)
          .children(tab('write', ids.writeTab, ids.writePanel, 'Write'), tab('preview', ids.previewTab, ids.previewPanel, 'Preview')),
      ),
      h.div.class(styles.stack).children(
        h.div
          .class(styles.panel)
          .attr('id', ids.writePanel)
          .attr('role', props.mode === 'write' ? 'tabpanel' : undefined)
          .attr('aria-labelledby', ids.writeTab)
          .attr('aria-hidden', props.mode === 'write' ? undefined : 'true')
          .children(textarea),
        h.div
          .class(styles.panel)
          .attr('id', ids.previewPanel)
          .attr('role', props.mode === 'preview' ? 'tabpanel' : undefined)
          .attr('aria-labelledby', ids.previewTab)
          .attr('hidden', props.mode === 'write' ? '' : undefined)
          .children(props.mode === 'preview' && h.div.class(styles.preview).attr('data-pr-writing-preview', '').children(previewBody)),
      ),
    )
}
