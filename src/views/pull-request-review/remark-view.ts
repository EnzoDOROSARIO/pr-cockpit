import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { ReactionContent } from '../../domain/pull-request-activity.ts'
import type { PullRequestComment, Reaction, SubmittedReview } from '../../domain/pull-request-activity.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { Markdown, parseMarkdown } from '../components/markdown.ts'
import { AuthorMark } from '../components/pull-request-meta.ts'
import { RelativeTime } from '../components/relative-time.ts'
import { css } from '../design/css.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf, isTaskRunning, taskOf } from './pull-request-review-state.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm, TaskProblem } from './review-field-view.ts'
import { reactionTaskKey } from './review-task-keys.ts'

const styles = {
  remark: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0, fontFamily: 'sans', fontSize: 'sm' }),
  head: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, minWidth: 0, color: 'fg-muted' }),
  actions: css.class({ display: 'flex', alignItems: 'center', gap: 0.25, marginInlineStart: 'auto' }),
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
    '&[aria-pressed]': { cursor: 'pointer' },
    '&[aria-pressed="true"]': { borderColor: 'accent', backgroundColor: 'accent-subtle', color: 'accent-ink' },
    phone: { minHeight: '36px', paddingInline: 1.25 },
  }),
  handedOff: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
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

/** The reactions to one remark, or to the description (`subjectId` null), and the picker that adds one. */
export const ReactionBar = (
  h: ReviewH,
  options: { readonly subjectId: string | null; readonly reactions: ReadonlyArray<Reaction>; readonly context: ReviewContext },
) => {
  const { subjectId, reactions } = options
  const { review, permissions } = options.context
  const key = reactionTaskKey(subjectId)
  const task = taskOf(review, key)
  const running = isTaskRunning(task)
  if (!permissions.comment && reactions.length === 0) {
    return null
  }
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
              .disabled(running)
              .on('click', reviewing(ReviewMessage.PickedReaction({ subjectId, content, reacted: !viewerHasReacted })))
              .children(`${emoji} ${count}`)
          : h.span.key(content).class(styles.reaction).attr('role', 'img').attr('aria-label', `${name}, ${count}`).children(`${emoji} ${count}`)
      }),
      permissions.comment &&
        h.button
          .key('picker')
          .attr('type', 'button')
          .class(buttonClasses.ghostXs)
          .attr('aria-expanded', String(open))
          .disabled(running)
          .on('click', reviewing(ReviewMessage.ToggledReactionPicker({ subjectId, open: !open })))
          .children('React'),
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

/** Puts a prompt about the remark or thread in the linked thread's message box; nothing without a linked thread. */
export const FixFindingButton = (h: ReviewH, subjectId: string, context: ReviewContext) => {
  const { handoff } = context
  if (handoff === null) {
    return null
  }
  const tip = `Puts a prompt in the message box of ${handoff.title === null ? 'the linked thread' : `“${handoff.title}”`}, for you to review and send`
  return h.button
    .attr('type', 'button')
    .class(buttonClasses.ghostXs)
    .attr('data-tip', tip)
    .attr('aria-description', tip)
    .attr('data-pr-fix-finding', subjectId)
    .on('click', reviewing(ReviewMessage.ClickedFixFinding({ subjectId })))
    .children('Fix in thread')
}

export const HandedOffNote = (h: ReviewH, subjectId: string, context: ReviewContext) => {
  const { handedOff } = context.review
  return handedOff?.subjectId === subjectId
    ? h.p
        .class(styles.handedOff)
        .attr('role', 'status')
        .children(
          `Prompt put in the message box of ${handedOff.threadTitle === null ? 'the thread' : `“${handedOff.threadTitle}”`}: review it there, then send it.${handedOff.unread ? ' It says that later comments of this thread are not in it.' : ''}`,
        )
    : null
}

const RemarkBody = (h: ReviewH, remark: PullRequestComment | SubmittedReview, pullRequest: PullRequestTarget) =>
  Markdown(h, { document: parseMarkdown(remark.body), baseUrl: remark.url, pullRequest, subjectId: remark.id }).attr('data-pr-remark-body', '')

export interface RemarkOptions {
  readonly remark: PullRequestComment | SubmittedReview
  readonly context: ReviewContext
  readonly place: 'conversation' | 'thread'
  /** What stands between the author and the time, such as `approved these changes`. */
  readonly said: string
  /** A thread is handed over whole, from its own row of buttons. */
  readonly fixable: boolean
}

/** One thing a person wrote: who, when, the text, its reactions, and its edit form when it is the viewer's own. */
export const Remark = (h: ReviewH, options: RemarkOptions) => {
  const { remark, context } = options
  const edit: ReviewField = { _tag: 'Edit', commentId: remark.id, place: options.place }
  const editing = fieldTextOf(context.review, edit)
  const canEdit = 'viewerCanEdit' in remark && remark.viewerCanEdit
  const written = remark.body.trim() !== ''
  const body = [
    written && h.lazy(RemarkBody, remark, context.pullRequest),
    written && ReactionBar(h, { subjectId: remark.id, reactions: remark.reactions, context }),
  ]
  return h.article
    .key(remark.id)
    .class(styles.remark)
    .attr('data-pr-remark', remark.id)
    .attr('aria-label', `${remark.author?.login ?? 'Deleted account'} ${options.said}`)
    .children(
      h.div.class(styles.head).children(
        AuthorMark(h, remark.author),
        h.span.children(options.said),
        RelativeTime(h, { atMillis: remark.createdAt.epochMilliseconds, nowMillis: context.nowMillis, verb: 'Written' }),
        remark.editedAt !== null && h.span.attr('data-pr-remark-edited', '').children('edited'),
        remark.isHidden && h.span.class(panelClasses.chip).children('Hidden'),
        h.span.class(styles.actions).children(
          canEdit &&
            editing === null &&
            h.button
              .attr('type', 'button')
              .class(buttonClasses.ghostXs)
              .on('click', reviewing(ReviewMessage.OpenedField({ field: edit, text: remark.body })))
              .children('Edit'),
          options.fixable && written && FixFindingButton(h, remark.id, context),
          h.a
            .class(buttonClasses.ghostXs)
            .attr('href', remark.url)
            .attr('target', '_blank')
            .attr('rel', 'noreferrer')
            .attr('aria-label', 'Open on the forge')
            .children(h.span.class(iconMasks.globe).attr('aria-hidden', 'true')),
        ),
      ),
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
        : remark.isHidden && written
          ? h.details.children(h.summary.class(styles.hidden).children('Show the hidden comment'), body)
          : body,
      options.fixable && HandedOffNote(h, remark.id, context),
    )
}
