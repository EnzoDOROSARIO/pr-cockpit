import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { panelClasses } from '@notrecode/web-plugin/panel'
import type { ReviewThread } from '../../domain/pull-request-activity.ts'
import { anchorLabel } from '../../domain/diff-placement.ts'
import { chosenLinesLabelOf } from '../pull-request-handoff/chosen-lines-state.ts'
import { parseUnifiedPatch } from '../../domain/unified-patch.ts'
import { css } from '../design/css.ts'
import { DiffRow } from '../pull-request-detail/diff-row.ts'
import { reviewFieldKey, ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf, isTaskRunning, taskOf, threadCommentsOf } from './pull-request-review-state.ts'
import { AddDiscussionButton, FixFindingButton, HandoffNote, Remark } from './remark-view.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm, TaskProblem } from './review-field-view.ts'
import { HeldReplyNotice, MaybeSentNotice } from './review-notices.ts'
import { resolveTaskKey, threadCommentsTaskKey } from './review-task-keys.ts'

const styles = {
  thread: css.class({
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border-strong',
    borderRadius: 'md',
    backgroundColor: 'bg',
    overflow: 'hidden',
    fontFamily: 'sans',
    fontSize: 'sm',
  }),
  head: css.class({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 1,
    width: '100%',
    minWidth: 0,
    paddingBlock: 0.75,
    paddingInline: 1,
    borderWidth: '0',
    backgroundColor: 'bg-muted',
    color: 'fg-muted',
    fontSize: 'sm',
    textAlign: 'start',
    cursor: 'pointer',
    _hover: { backgroundColor: 'bg-hover' },
  }),
  place: css.class({ minWidth: 0, fontFamily: 'mono', fontSize: 'xs', overflowWrap: 'anywhere' }),
  range: css.class({ minWidth: 0, fontFamily: 'sans', fontSize: 'sm', overflowWrap: 'anywhere' }),
  excerpt: css.class({ fontFamily: 'mono', fontSize: 'xs', lineHeight: 'code' }),
  comments: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0, padding: 1 }),
  actions: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }),
}

const EXCERPT_LINES = 4

const ThreadExcerpt = (h: ReviewH, thread: ReviewThread) =>
  h.div
    .class(styles.excerpt)
    .attr('data-pr-thread-excerpt', '')
    .children(
      parseUnifiedPatch(thread.diffHunk)
        .flatMap(hunk => hunk.lines)
        .slice(-EXCERPT_LINES)
        .map((line, index) => DiffRow(h, { line, tokens: null, commented: false, gutter: null }).key(String(index))),
    )

export const threadPlaceOf = (thread: ReviewThread): string => {
  if (thread.line === null) {
    return thread.path
  }
  const startSide = thread.startSide ?? thread.side
  const startLine = thread.startLine
  const start = startLine === null || (startLine === thread.line && startSide === thread.side) ? null : { side: startSide, line: startLine }
  return `${thread.path}, ${anchorLabel({ start, end: { side: thread.side, line: thread.line } })}`
}

export const commentCountLabel = (count: number, hasMore: boolean) => `${count}${hasMore ? '+' : ''} ${count === 1 && !hasMore ? 'comment' : 'comments'}`

export const threadRangeLabelOf = (thread: ReviewThread): string | null => {
  if (thread.line === null || thread.startLine === null) {
    return null
  }
  const startSide = thread.startSide ?? thread.side
  if (thread.startLine === thread.line && startSide === thread.side) {
    return null
  }
  return chosenLinesLabelOf({
    path: thread.path,
    start: { side: startSide, line: thread.startLine },
    end: { side: thread.side, line: thread.line },
  })
}

export const ThreadCard = (h: ReviewH, options: { readonly thread: ReviewThread; readonly context: ReviewContext; readonly onItsLine: boolean }) => {
  const { thread, context, onItsLine } = options
  const { review } = context
  const open = review.threadFolds[thread.id] ?? !thread.isResolved
  const { comments, nextCommentsCursor } = threadCommentsOf(thread, review)
  const reply: ReviewField = { _tag: 'Reply', threadId: thread.id }
  const replying = fieldTextOf(review, reply)
  const resolving = taskOf(review, resolveTaskKey(thread.id))
  const loading = taskOf(review, threadCommentsTaskKey(thread.id))
  const place = threadPlaceOf(thread)
  const range = threadRangeLabelOf(thread)
  return h.section
    .key(`thread:${thread.id}`)
    .class(styles.thread)
    .attr('aria-label', `Thread on ${place}`)
    .attr('data-pr-thread', thread.id)
    .children(
      h.button
        .attr('type', 'button')
        .class(styles.head)
        .attr('aria-expanded', String(open))
        .on('click', reviewing(ReviewMessage.ToggledThread({ threadId: thread.id, open: !open })))
        .children(
          h.span.class(open ? iconMasks.chevronDown : iconMasks.chevron).attr('aria-hidden', 'true'),
          !onItsLine && h.span.class(styles.place).children(place),
          onItsLine && range !== null && h.span.class(styles.range).attr('data-pr-thread-range', '').children(range),
          h.span.children(commentCountLabel(comments.length, nextCommentsCursor !== null)),
          thread.isResolved && h.span.class(`${panelClasses.chip} ${panelClasses.chipSuccess}`).attr('data-pr-thread-resolved', '').children('Resolved'),
          thread.isOutdated && h.span.class(panelClasses.chip).attr('data-pr-thread-outdated', '').children('Outdated'),
        ),
      open && !onItsLine && h.lazy(ThreadExcerpt, thread),
      open &&
        h.div.class(styles.comments).children(
          comments.map(comment => Remark(h, { remark: comment, context, place: 'thread', said: 'commented', fixable: false })),
          nextCommentsCursor !== null &&
            h.button
              .attr('type', 'button')
              .class(buttonClasses.ghostSm)
              .attr('aria-busy', String(isTaskRunning(loading)))
              .disabled(isTaskRunning(loading))
              .on('click', reviewing(ReviewMessage.ClickedMoreThreadComments({ threadId: thread.id, cursor: nextCommentsCursor })))
              .children(isTaskRunning(loading) ? 'Loading more comments…' : 'Load more comments'),
          TaskProblem(h, loading),
          replying !== null &&
            ReviewFieldForm(h, {
              field: reply,
              context,
              text: replying,
              label: `Reply to the thread on ${place}`,
              placeholder: 'Write a reply',
              submit: 'Reply',
              submitting: 'Replying…',
              closes: true,
            }),
          replying === null && MaybeSentNotice(h, context, reviewFieldKey(reply)),
          HeldReplyNotice(h, context, thread.id),
          h.div.class(styles.actions).children(
            thread.viewerCanReply &&
              replying === null &&
              h.button
                .attr('type', 'button')
                .class(buttonClasses.secondarySm)
                .on('click', reviewing(ReviewMessage.OpenedField({ field: reply, text: '' })))
                .children('Reply'),
            thread.viewerCanToggleResolved &&
              h.button
                .attr('type', 'button')
                .class(buttonClasses.ghostSm)
                .attr('aria-busy', String(isTaskRunning(resolving)))
                .disabled(isTaskRunning(resolving))
                .on('click', reviewing(ReviewMessage.ClickedSetThreadResolved({ threadId: thread.id, resolved: !thread.isResolved })))
                .children(thread.isResolved ? 'Reopen' : 'Resolve'),
            FixFindingButton(h, thread.id, context),
            AddDiscussionButton(h, thread.id, context),
          ),
          TaskProblem(h, resolving),
          HandoffNote(h, thread.id, context),
        ),
    )
}
