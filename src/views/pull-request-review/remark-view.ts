import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { ReactionContent } from '../../domain/pull-request-activity.ts'
import type { PullRequestComment, Reaction, SubmittedReview, SubmittedReviewState } from '../../domain/pull-request-activity.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { VerdictFreshness } from '../../domain/verdict-freshness.ts'
import { Markdown, parseMarkdown } from '../components/markdown.ts'
import { AuthorMark } from '../components/pull-request-meta.ts'
import { RelativeTime } from '../components/relative-time.ts'
import { css } from '../design/css.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { HandoffMessage } from '../pull-request-handoff/handoff-message.ts'
import { handoffButtonStyle } from '../pull-request-handoff/handoff-button-style.ts'
import {
  discussionButtonWordsOf,
  handoffButtonBlockedBy,
  handoffButtonBusyOf,
  handoffButtonWordsOf,
  handoffNoteTextOf,
  handoffProblemMessageOf,
  sameHandoffSubject,
} from '../pull-request-handoff/handoff-state.ts'
import type { HandoffSubject } from '../pull-request-handoff/handoff-state.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf, isTaskRunning, taskOf } from './pull-request-review-state.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm, TaskProblem } from './review-field-view.ts'
import { reactionTaskKey } from './review-task-keys.ts'

const styles = {
  remark: css.class({ display: 'flex', flexDirection: 'column', minWidth: 0, fontFamily: 'sans', fontSize: 'sm' }),
  head: css.class({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 0.75,
    minWidth: 0,
    minHeight: '24px',
    color: 'fg-muted',
    '& [data-pull-request-author]': { color: 'fg', fontWeight: 'medium' },
  }),
  verdictIcon: css.class({ display: 'inline-flex', flex: 'none', width: '14px', height: '14px', '& > span': { width: '14px', height: '14px' } }),
  successInk: css.class({ color: 'success-ink' }),
  dangerInk: css.class({ color: 'danger-ink' }),
  mutedInk: css.class({ color: 'fg-muted' }),
  said: css.class({ color: 'fg-muted' }),
  time: css.class({ color: 'fg-muted', fontSize: 'xs', whiteSpace: 'nowrap' }),
  edited: css.class({ color: 'fg-subtle', fontSize: 'xs' }),
  actions: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.25, marginInlineStart: 'auto' }),
  iconButton: css.class({
    '&:is(a, button)': {
      paddingBlock: 0,
      paddingInline: 0,
      gap: 0,
      width: '24px',
      minWidth: '24px',
      height: '24px',
      minHeight: '24px',
      phone: { width: '44px', minWidth: '44px', height: '44px', minHeight: '44px' },
    },
  }),
  content: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.75,
    minWidth: 0,
    marginTop: 0.5,
    marginInlineStart: 2.5,
    paddingInlineStart: 0.75,
    phone: { marginInlineStart: 0, paddingInlineStart: 0 },
  }),
  hidden: css.class({ color: 'fg-muted', cursor: 'pointer' }),
  reactions: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }),
  reaction: css.class({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.5,
    minHeight: '24px',
    paddingBlock: 0,
    paddingInline: 0.75,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'full',
    backgroundColor: 'bg',
    color: 'fg-muted',
    fontSize: 'xs',
    fontVariantNumeric: 'tabular-nums',
    transitionProperty: 'background-color, opacity',
    transitionDuration: 'fast',
    transitionTimingFunction: 'out',
    '&[aria-pressed]': { cursor: 'pointer' },
    '&[aria-pressed="true"]': { borderColor: 'accent', backgroundColor: 'accent-subtle', color: 'accent-ink' },
    _focusVisible: { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '2px' },
    '@media (prefers-reduced-motion: reduce)': { transitionProperty: 'none' },
    phone: { minHeight: '44px', minWidth: '44px', paddingInline: 1.25 },
  }),
  handedOff: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
  handoffProblem: css.class({ margin: 0, color: 'danger-ink', fontSize: 'sm', overflowWrap: 'anywhere' }),
  footHandoff: css.class({ '&:is(button)': { color: 'fg-muted' } }),
}

const reactionFaces: Readonly<Record<ReactionContent, { readonly emoji: string; readonly name: string }>> = {
  'thumbs-up': { emoji: '👍', name: 'Thumbs up' },
  'thumbs-down': { emoji: '👎', name: 'Thumbs down' },
  laugh: { emoji: '😄', name: 'Laugh' },
  hooray: { emoji: '🎉', name: 'Hooray' },
  confused: { emoji: '😕', name: 'Confused' },
  heart: { emoji: '❤️', name: 'Heart' },
  rocket: { emoji: '🚀', name: 'Rocket' },
  eyes: { emoji: '👀', name: 'Eyes' },
}

const ReactButton = (
  h: ReviewH,
  options: { readonly subjectId: string | null; readonly reactions: ReadonlyArray<Reaction>; readonly context: ReviewContext },
) => {
  const { subjectId, context } = options
  const { review } = context
  const key = reactionTaskKey(subjectId)
  const running = isTaskRunning(taskOf(review, key))
  const open = review.reactionPicker === key
  return h.button
    .key('react')
    .attr('type', 'button')
    .class(buttonClasses.ghostXs)
    .attr('aria-expanded', String(open))
    .disabled(running)
    .on('click', reviewing(ReviewMessage.ToggledReactionPicker({ subjectId, open: !open })))
    .children('React')
}

const ReactionRow = (
  h: ReviewH,
  options: {
    readonly subjectId: string | null
    readonly reactions: ReadonlyArray<Reaction>
    readonly context: ReviewContext
    readonly includeReact?: boolean
  },
) => {
  const { subjectId, reactions, context, includeReact = false } = options
  const { review, permissions } = context
  const key = reactionTaskKey(subjectId)
  const task = taskOf(review, key)
  const open = review.reactionPicker === key
  const missing = ReactionContent.literals.filter(content => !reactions.some(reaction => reaction.content === content && reaction.viewerHasReacted))
  return h.div
    .class(styles.reactions)
    .attr('role', 'group')
    .attr('aria-label', subjectId === null ? 'Reactions to the description' : 'Reactions')
    .attr('data-pr-reactions', subjectId ?? 'description')
    .children(
      reactions.map(({ content, count, viewerHasReacted }) => {
        const { emoji, name } = reactionFaces[content]
        return permissions.comment
          ? h.button
              .key(content)
              .attr('type', 'button')
              .class(styles.reaction)
              .attr('aria-label', `${name}, ${count}`)
              .attr('aria-pressed', String(viewerHasReacted))
              .disabled(isTaskRunning(task))
              .on('click', reviewing(ReviewMessage.PickedReaction({ subjectId, content, reacted: !viewerHasReacted })))
              .children(`${emoji} ${count}`)
          : h.span.key(content).class(styles.reaction).attr('role', 'img').attr('aria-label', `${name}, ${count}`).children(`${emoji} ${count}`)
      }),
      includeReact && permissions.comment && ReactButton(h, { subjectId, reactions, context }),
      open &&
        permissions.comment &&
        missing.map(content =>
          h.button
            .key(`add-${content}`)
            .attr('type', 'button')
            .class(styles.reaction)
            .attr('aria-label', `React with ${reactionFaces[content].name.toLowerCase()}`)
            .on('click', reviewing(ReviewMessage.PickedReaction({ subjectId, content, reacted: true })))
            .children(reactionFaces[content].emoji),
        ),
      TaskProblem(h, task),
    )
}

export const ReactionBar = (
  h: ReviewH,
  options: { readonly subjectId: string | null; readonly reactions: ReadonlyArray<Reaction>; readonly context: ReviewContext },
) => {
  const { reactions } = options
  const { permissions } = options.context
  if (!permissions.comment && reactions.length === 0) {
    return null
  }
  return ReactionRow(h, { ...options, includeReact: true })
}

export const FixFindingButton = (h: ReviewH, subjectId: string, context: ReviewContext, size: 'xs' | 'sm' = 'xs') => {
  const view = context.handoffView
  if (view === null) {
    return null
  }
  const subject: HandoffSubject = { _tag: 'Finding', subjectId }
  const words = handoffButtonWordsOf(view.targets)
  const busy = handoffButtonBusyOf(view, subject)
  const blocked = handoffButtonBlockedBy(view)
  return h.button
    .attr('type', 'button')
    .class(size === 'sm' ? `${buttonClasses.ghostSm} ${handoffButtonStyle} ${styles.footHandoff}` : `${buttonClasses.ghostXs} ${handoffButtonStyle}`)
    .attr('data-tip', words.tip)
    .attr('aria-description', words.tip)
    .attr('data-pr-fix-finding', subjectId)
    .attr('aria-haspopup', words.hasPopup ? 'dialog' : undefined)
    .attr('aria-busy', String(busy))
    .attr('aria-disabled', blocked ? 'true' : undefined)
    .on('click', PullRequestDetailPanelMessage.GotHandoffMessage({ message: HandoffMessage.Pressed({ subject }) }))
    .children(words.label)
}

export const AddDiscussionButton = (h: ReviewH, subjectId: string, context: ReviewContext, size: 'xs' | 'sm' = 'xs') => {
  const view = context.handoffView
  if (view === null) {
    return null
  }
  const subject: HandoffSubject = { _tag: 'Discussion', subjectId }
  const words = discussionButtonWordsOf(view.targets)
  const busy = handoffButtonBusyOf(view, subject)
  const blocked = handoffButtonBlockedBy(view)
  return h.button
    .attr('type', 'button')
    .class(size === 'sm' ? `${buttonClasses.ghostSm} ${handoffButtonStyle} ${styles.footHandoff}` : `${buttonClasses.ghostXs} ${handoffButtonStyle}`)
    .attr('data-tip', words.tip)
    .attr('aria-description', words.tip)
    .attr('data-pr-add-discussion', subjectId)
    .attr('aria-haspopup', words.hasPopup ? 'dialog' : undefined)
    .attr('aria-busy', String(busy))
    .attr('aria-disabled', blocked ? 'true' : undefined)
    .on('click', PullRequestDetailPanelMessage.GotHandoffMessage({ message: HandoffMessage.Pressed({ subject }) }))
    .children(words.label)
}

const remarkHandoffSubjects = (subjectId: string): ReadonlyArray<HandoffSubject> => [
  { _tag: 'Finding', subjectId },
  { _tag: 'Discussion', subjectId },
]

export const remarkHasHandoffFeedback = (context: ReviewContext, subjectId: string): boolean => {
  const subjects = remarkHandoffSubjects(subjectId)
  const view = context.handoffView
  const problem = view === null ? null : subjects.reduce<string | null>((found, subject) => found ?? handoffProblemMessageOf(view, subject), null)
  if (problem !== null) {
    return true
  }
  const { handedOff } = context.review
  return handedOff !== null && subjects.some(subject => sameHandoffSubject(handedOff.subject, subject))
}

const HandoffFeedbackAt = (h: ReviewH, subjects: ReadonlyArray<HandoffSubject>, marker: string, context: ReviewContext) => {
  const { handoffView, review } = context
  const problem = handoffView === null ? null : subjects.reduce<string | null>((found, subject) => found ?? handoffProblemMessageOf(handoffView, subject), null)
  if (problem !== null) {
    return h.p.class(styles.handoffProblem).attr('role', 'alert').attr('data-pr-handoff-problem', marker).children(problem)
  }
  const { handedOff } = review
  return handedOff !== null && subjects.some(subject => sameHandoffSubject(handedOff.subject, subject))
    ? h.p.class(styles.handedOff).attr('role', 'status').children(handoffNoteTextOf(handedOff))
    : null
}

export const HandoffFeedback = (h: ReviewH, subject: HandoffSubject, marker: string, context: ReviewContext) => HandoffFeedbackAt(h, [subject], marker, context)

export const HandoffNote = (h: ReviewH, subjectId: string, context: ReviewContext) => HandoffFeedbackAt(h, remarkHandoffSubjects(subjectId), subjectId, context)

const RemarkBody = (h: ReviewH, remark: PullRequestComment | SubmittedReview, pullRequest: PullRequestTarget) =>
  Markdown(h, { document: parseMarkdown(remark.body), baseUrl: remark.url, pullRequest, subjectId: remark.id }).attr('data-pr-remark-body', '')

export interface RemarkVerdict {
  readonly state: SubmittedReviewState
  readonly freshness: VerdictFreshness | null
}

export interface RemarkOptions {
  readonly remark: PullRequestComment | SubmittedReview
  readonly context: ReviewContext
  readonly place: 'conversation' | 'thread'
  readonly said: string
  readonly fixable: boolean
  readonly verdict?: RemarkVerdict
}

const toneOfVerdict = (verdict: RemarkVerdict | undefined): { readonly icon: string | null; readonly className: string } | null => {
  if (verdict === undefined) {
    return null
  }
  const icon = verdict.state === 'approved' ? iconMasks.check : verdict.state === 'changes-requested' ? iconMasks.alert : null
  if (verdict.freshness !== 'current') {
    return { icon, className: styles.mutedInk }
  }
  if (verdict.state === 'approved') {
    return { icon, className: styles.successInk }
  }
  if (verdict.state === 'changes-requested') {
    return { icon, className: styles.dangerInk }
  }
  return { icon: null, className: styles.mutedInk }
}

export const Remark = (h: ReviewH, options: RemarkOptions) => {
  const { remark, context } = options
  const edit: ReviewField = { _tag: 'Edit', commentId: remark.id, place: options.place }
  const editing = fieldTextOf(context.review, edit)
  const canEdit = 'viewerCanEdit' in remark && remark.viewerCanEdit
  const written = remark.body.trim() !== ''
  const key = reactionTaskKey(remark.id)
  const pickerOpen = context.review.reactionPicker === key
  const canReact = context.permissions.comment
  const reactions = remark.reactions
  const task = taskOf(context.review, key)
  const failed = task !== null && task.failure !== null
  const showReactions = reactions.length > 0 || (canReact && pickerOpen) || failed
  const tone = toneOfVerdict(options.verdict)
  const text = written && h.lazy(RemarkBody, remark, context.pullRequest)
  const reactionsRow = showReactions && ReactionRow(h, { subjectId: remark.id, reactions, context })
  const shown =
    remark.isHidden && written
      ? [h.details.children(h.summary.class(styles.hidden).children('Show the hidden comment'), text), reactionsRow]
      : [text, reactionsRow]
  const handoff = options.fixable ? HandoffNote(h, remark.id, context) : null
  const hasContent = editing !== null || written || showReactions || handoff !== null
  return h.article
    .key(remark.id)
    .class(`${styles.remark} ${phoneTargets}`)
    .attr('data-pr-remark', remark.id)
    .attr('aria-label', `${remark.author?.login ?? 'Deleted account'} ${options.said}`)
    .children(
      h.div.class(styles.head).children(
        AuthorMark(h, remark.author, { size: 'large' }),
        tone !== null &&
          tone.icon !== null &&
          h.span.class(`${styles.verdictIcon} ${tone.className}`).attr('aria-hidden', 'true').children(h.span.class(tone.icon).attr('aria-hidden', 'true')),
        options.place === 'conversation' && h.span.class(tone?.className ?? styles.said).children(options.said),
        h.span.class(styles.time).children(RelativeTime(h, { atMillis: remark.createdAt.epochMilliseconds, nowMillis: context.nowMillis, verb: 'Written' })),
        remark.editedAt !== null && h.span.class(styles.edited).attr('data-pr-remark-edited', '').children('edited'),
        remark.isHidden && h.span.class(panelClasses.chip).children('Hidden'),
        h.span.class(styles.actions).children(
          written && canReact && editing === null && ReactButton(h, { subjectId: remark.id, reactions, context }),
          canEdit &&
            editing === null &&
            h.button
              .attr('type', 'button')
              .class(buttonClasses.ghostXs)
              .on('click', reviewing(ReviewMessage.OpenedField({ field: edit, text: remark.body })))
              .children('Edit'),
          options.fixable && written && FixFindingButton(h, remark.id, context),
          options.fixable && written && AddDiscussionButton(h, remark.id, context),
          h.a
            .class(`${buttonClasses.ghostXs} ${styles.iconButton}`)
            .attr('href', remark.url)
            .attr('target', '_blank')
            .attr('rel', 'noreferrer')
            .attr('aria-label', 'Open on the forge')
            .attr('data-tip', 'Open on the forge')
            .children(h.span.class(iconMasks.link).attr('aria-hidden', 'true')),
        ),
      ),
      hasContent &&
        h.div.class(styles.content).children(
          editing !== null
            ? ReviewFieldForm(h, {
                field: edit,
                context,
                text: editing,
                label: 'Edit your comment',
                placeholder: '',
                submit: 'Save',
                submitting: 'Saving…',
                closes: true,
              })
            : shown,
          handoff,
        ),
    )
}
