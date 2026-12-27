import type { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { iconMasks } from '@notrecode/web-plugin/icons'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import { PULL_REQUEST_DESCRIPTION_MAX_LENGTH } from '../../domain/pull-request-text-edit.ts'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { Markdown, parseMarkdown } from '../components/markdown.ts'
import { css } from '../design/css.ts'
import { DescriptionMessage } from './description-edit-message.ts'
import { descriptionBodyOf, descriptionEditorOf, descriptionNoticeOf, descriptionSavingOf, textareaTextOf } from './description-edit-state.ts'
import type { DescriptionEditState, DescriptionEditor, DescriptionNotice } from './description-edit-state.ts'
import { gotDescriptionMessage } from './pull-request-detail-panel-message.ts'
import type { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { remarkLinkMessageFor } from './remark-link-press.ts'

type H = Html.H<PullRequestDetailPanelMessage>

const styles = {
  description: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }),
  row: css.class({
    display: 'flex',
    alignItems: 'flex-start',
    gap: 0.5,
    minWidth: 0,
    _hover: { '& [data-pr-description-edit]': { opacity: 1 } },
    '&:focus-within [data-pr-description-edit]': { opacity: 1 },
  }),
  body: css.class({ flex: '1 1 0', minWidth: 0 }),
  quiet: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
  editWrap: css.class({
    display: 'flex',
    flex: 'none',
    opacity: 0,
    transitionProperty: 'opacity',
    transitionDuration: 'fast',
    transitionTimingFunction: 'hover',
    _motionReduce: { transitionProperty: 'none' },
    touch: { opacity: 1 },
  }),
  editIcon: css.class({ width: '12px', height: '12px' }),
  notice: css.class({
    display: 'flex',
    alignItems: 'flex-start',
    gap: 0.5,
    minWidth: 0,
    paddingBlock: 1,
    paddingInline: 1.5,
    borderRadius: 'md',
    backgroundColor: 'warning-subtle',
    color: 'fg',
    fontSize: 'xs',
  }),
  noticeDanger: css.class({ backgroundColor: 'danger-subtle' }),
  noticeIcon: css.class({
    display: 'inline-flex',
    flex: 'none',
    width: '14px',
    height: '14px',
    marginTop: 0.25,
    color: 'warning-ink',
    '& > span': { width: '14px', height: '14px' },
  }),
  noticeDangerIcon: css.class({ color: 'danger-ink' }),
  noticeText: css.class({ margin: 0, color: 'fg', fontSize: 'xs', overflowWrap: 'anywhere' }),
  card: css.class({
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border-strong',
    borderRadius: 'lg',
    backgroundColor: 'bg-raised',
    '&:has(textarea:focus)': { borderColor: 'focus', boxShadow: '0 0 0 1px var(--notre-color-focus)' },
  }),
  editor: css.class({ display: 'flex', flexDirection: 'column', minWidth: 0, fontFamily: 'sans', fontSize: 'sm' }),
  changed: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0, padding: 1.5 }),
  warningText: css.class({ margin: 0, color: 'warning-ink', fontSize: 'xs', overflowWrap: 'anywhere' }),
  currentBox: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.5,
    minWidth: 0,
    padding: 1,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    backgroundColor: 'bg-muted',
  }),
  currentLabel: css.class({ color: 'warning-ink', fontSize: 'xs', fontWeight: 'medium' }),
  currentBody: css.class({ minWidth: 0, color: 'fg', fontSize: 'sm' }),
  failure: css.class({ margin: 0, paddingInline: 1.5, paddingTop: 0.75, color: 'danger-ink', fontSize: 'xs', overflowWrap: 'anywhere' }),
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
  footer: css.class({ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.75, minWidth: 0, padding: 0.75, paddingInlineStart: 1.5 }),
}

const parsedDescriptions = new Map<string, { readonly body: string; readonly document: ReturnType<typeof parseMarkdown> }>()

const parsedDescriptionOf = (body: string) => {
  const held = parsedDescriptions.get(body)
  if (held !== undefined) {
    return held.document
  }
  const document = parseMarkdown(body)
  parsedDescriptions.set(body, { body, document })
  return document
}

const Pencil = (h: H, pullRequest: PullRequestTarget) =>
  h.span
    .class(styles.editWrap)
    .attr('data-pr-description-edit', '')
    .children(
      h.button
        .attr('type', 'button')
        .class(buttonClasses.iconSm)
        .attr('aria-label', 'Edit description')
        .on('click', gotDescriptionMessage(DescriptionMessage.ClickedEdit({ pullRequest })))
        .children(h.span.class(`${iconMasks.pencil} ${styles.editIcon}`).attr('aria-hidden', 'true')),
    )

const TickNotice = (h: H, notice: DescriptionNotice, forgeName: string) => {
  const failed = notice._tag === 'Failed'
  return h.div
    .class(`${styles.notice} ${failed ? styles.noticeDanger : ''}`)
    .attr('role', failed ? 'alert' : 'status')
    .attr('data-pr-description-notice', failed ? 'failed' : 'changed')
    .children(
      h.span
        .class(`${styles.noticeIcon} ${failed ? styles.noticeDangerIcon : ''}`)
        .attr('aria-hidden', 'true')
        .children(h.span.class(iconMasks.alert).attr('aria-hidden', 'true')),
      h.p
        .class(styles.noticeText)
        .children(
          failed
            ? [h.strong.children('Could not save the description'), `: ${notice.message}`]
            : `The description changed on ${forgeName}. Nothing was overwritten; the description now on ${forgeName} is shown.`,
        ),
    )
}

const ChangedWarning = (
  h: H,
  options: {
    readonly current: string
    readonly forgeName: string
    readonly pullRequest: PullRequestTarget
    readonly detail: PullRequestDetail
  },
) =>
  h.div
    .class(styles.changed)
    .attr('data-pr-description-changed', '')
    .attr('role', 'status')
    .children(
      h.p
        .class(styles.warningText)
        .children(
          `This description changed on ${options.forgeName}. Your text is kept; the description now on ${options.forgeName} is shown below. Saving again will replace it.`,
        ),
      h.div
        .class(styles.currentBox)
        .attr('data-pr-description-current', '')
        .children(
          h.span.class(styles.currentLabel).children(`Current description on ${options.forgeName}`),
          options.current.trim() === ''
            ? h.p.class(styles.previewEmpty).children('No description provided.')
            : h.div.class(styles.currentBody).children(
                Markdown(h, {
                  document: parsedDescriptionOf(options.current),
                  baseUrl: options.detail.url,
                  pullRequest: options.pullRequest,
                  imageText: { _tag: 'Description' },
                  onRemarkLink: address => remarkLinkMessageFor(address, options.pullRequest),
                }),
              ),
        ),
    )

const DescriptionEditorView = (
  h: H,
  options: {
    readonly detail: PullRequestDetail
    readonly pullRequest: PullRequestTarget
    readonly forgeName: string
    readonly editor: DescriptionEditor
    readonly saving: boolean
  },
) => {
  const { detail, pullRequest, forgeName, editor, saving } = options
  const preview = editor.preview
  const base = `${pullRequest.host}-${pullRequest.repository}-${pullRequest.number}-description`.replaceAll(/[^A-Za-z0-9_-]+/gu, '-')
  const writeTabId = `${base}-write-tab`
  const previewTabId = `${base}-preview-tab`
  const writePanelId = `${base}-write-panel`
  const previewPanelId = `${base}-preview-panel`
  const tab = (which: 'write' | 'preview', label: string, id: string, panelId: string) =>
    h.button
      .key(`tab:${which}`)
      .attr('type', 'button')
      .attr('role', 'tab')
      .attr('id', id)
      .attr('aria-selected', String(preview === (which === 'preview')))
      .attr('aria-controls', panelId)
      .attr('tabIndex', preview === (which === 'preview') ? '0' : '-1')
      .class(`${styles.tab} ${phoneTargets}`)
      .disabled(saving)
      .on('click', gotDescriptionMessage(DescriptionMessage.SelectedMode({ pullRequest, mode: which })))
      .children(label)
  return h.div
    .class(`${styles.card} ${styles.editor}`)
    .attr('data-pr-description-editor', '')
    .attr('aria-busy', String(saving))
    .on(
      'keydown',
      payload => {
        if (payload.composing || payload.repeat) {
          return undefined
        }
        if (payload.key === 'Enter' && (payload.ctrl || payload.meta) && !payload.shift && !payload.alt) {
          return gotDescriptionMessage(DescriptionMessage.Submitted({ pullRequest }))
        }
        if (payload.key === 'Escape') {
          return gotDescriptionMessage(DescriptionMessage.Cancelled({ pullRequest }))
        }
        return undefined
      },
      { preventDefault: true },
    )
    .children(
      editor.changedCurrent !== null && ChangedWarning(h, { current: editor.changedCurrent, forgeName, pullRequest, detail }),
      editor.failure !== null &&
        h.p
          .class(styles.failure)
          .attr('role', 'alert')
          .attr('data-pr-description-failure', '')
          .children(h.strong.children('Could not save the description'), `: ${editor.failure}`),
      h.div.class(styles.tabsRow).children(
        h.div
          .class(styles.tabs)
          .attr('role', 'tablist')
          .attr('aria-label', 'Markdown editor mode')
          .children(tab('write', 'Write', writeTabId, writePanelId), tab('preview', 'Preview', previewTabId, previewPanelId)),
      ),
      h.div.class(styles.stack).children(
        h.div
          .class(styles.panel)
          .attr('id', writePanelId)
          .attr('role', preview ? undefined : 'tabpanel')
          .attr('aria-labelledby', writeTabId)
          .attr('aria-hidden', preview ? 'true' : undefined)
          .children(
            h.textarea
              .class(`${styles.textarea} ${preview ? styles.textareaHidden : ''}`)
              .attr('aria-label', 'Pull request description')
              .attr('placeholder', 'Describe this pull request')
              .attr('rows', '6')
              .attr('maxlength', String(PULL_REQUEST_DESCRIPTION_MAX_LENGTH))
              .attr('tabIndex', preview ? '-1' : undefined)
              .attr('data-pr-description-textarea', '')
              .disabled(saving)
              .value(textareaTextOf(editor.body))
              .on('input', ({ value }) => gotDescriptionMessage(DescriptionMessage.Typed({ pullRequest, text: value }))),
          ),
        h.div
          .class(styles.panel)
          .attr('id', previewPanelId)
          .attr('role', preview ? 'tabpanel' : undefined)
          .attr('aria-labelledby', previewTabId)
          .attr('hidden', preview ? undefined : '')
          .children(
            preview &&
              h.div
                .class(styles.preview)
                .attr('data-pr-description-preview-body', '')
                .children(
                  editor.body.trim() === ''
                    ? h.p.class(styles.previewEmpty).children('Nothing to preview.')
                    : Markdown(h, {
                        document: parsedDescriptionOf(editor.body),
                        baseUrl: detail.url,
                        pullRequest,
                        imageText: { _tag: 'Unsent' },
                      }),
                ),
          ),
      ),
      h.div.class(styles.footer).children(
        h.button
          .attr('type', 'button')
          .class(`${buttonClasses.ghostSm} ${phoneTargets}`)
          .disabled(saving)
          .on('click', gotDescriptionMessage(DescriptionMessage.Cancelled({ pullRequest })))
          .children('Cancel'),
        h.button
          .attr('type', 'button')
          .class(`${buttonClasses.secondarySm} ${phoneTargets}`)
          .attr('aria-busy', String(saving))
          .disabled(saving)
          .on('click', gotDescriptionMessage(DescriptionMessage.Submitted({ pullRequest })))
          .children(saving ? 'Saving...' : 'Save'),
      ),
    )
}

export const DescriptionContent = (
  h: H,
  options: {
    readonly detail: PullRequestDetail
    readonly pullRequest: PullRequestTarget
    readonly forgeName: string
    readonly state: DescriptionEditState
  },
) => {
  const key = pullRequestTargetKey(options.pullRequest)
  const editor = descriptionEditorOf(options.state, key)
  if (editor !== null) {
    return h.div
      .class(styles.description)
      .attr('data-pr-description', '')
      .children(
        DescriptionEditorView(h, {
          detail: options.detail,
          pullRequest: options.pullRequest,
          forgeName: options.forgeName,
          editor,
          saving: descriptionSavingOf(options.state, key),
        }),
      )
  }
  const body = descriptionBodyOf(options.detail.body, options.state, key)
  const notice = descriptionNoticeOf(options.state, key)
  const editable = options.detail.viewerMayEdit
  return h.div.class(styles.description).children(
    notice !== null && TickNotice(h, notice, options.forgeName),
    h.div.class(styles.row).children(
      body.trim() === ''
        ? h.div.attr('data-pr-description', '').children(h.p.class(styles.quiet).children('No description provided.'))
        : h.div
            .class(styles.body)
            .attr('data-pr-description', '')
            .children(
              Markdown(h, {
                document: parsedDescriptionOf(body),
                baseUrl: options.detail.url,
                pullRequest: options.pullRequest,
                imageText: { _tag: 'Description' },
                onRemarkLink: address => remarkLinkMessageFor(address, options.pullRequest),
                ...(editable
                  ? {
                      onTaskListChange: (change: { readonly markerOffset: number; readonly checked: boolean }) =>
                        gotDescriptionMessage(DescriptionMessage.ClickedTask({ pullRequest: options.pullRequest, ...change })),
                    }
                  : null),
              }),
            ),
      editable && Pencil(h, options.pullRequest),
    ),
  )
}
