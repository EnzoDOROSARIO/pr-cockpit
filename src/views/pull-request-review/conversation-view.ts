import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { panelClasses, PanelParts } from '@notrecode/web-plugin/panel'
import { conversationEntriesOf } from '../../domain/pull-request-activity.ts'
import type { ConversationEntry, SubmittedReviewState } from '../../domain/pull-request-activity.ts'
import { css } from '../design/css.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf } from './pull-request-review-state.ts'
import { ReactionBar, Remark } from './remark-view.ts'
import type { ActivityDisplay, ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm } from './review-field-view.ts'
import { ThreadCard } from './review-thread-view.ts'

const styles = {
  conversation: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }),
  entry: css.class({
    padding: 1.25,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    minWidth: 0,
    '&[data-pr-verdict="approved"]': { borderColor: 'success' },
    '&[data-pr-verdict="changes-requested"]': { borderColor: 'danger' },
  }),
  line: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, margin: 0, color: 'fg-muted', fontSize: 'sm' }),
}

const reviewTexts: Readonly<Record<SubmittedReviewState, string>> = {
  approved: 'approved these changes',
  'changes-requested': 'requested changes',
  commented: 'reviewed',
  dismissed: 'left a review that was dismissed',
}

const Entry = (h: ReviewH, entry: ConversationEntry, context: ReviewContext) => {
  switch (entry._tag) {
    case 'Comment':
      return h.div
        .key(`comment:${entry.comment.id}`)
        .class(styles.entry)
        .children(Remark(h, { remark: entry.comment, context, place: 'conversation', said: 'commented', fixable: true }))
    case 'Review':
      return h.div
        .key(`review:${entry.review.id}`)
        .class(styles.entry)
        .attr('data-pr-verdict', entry.review.state)
        .children(Remark(h, { remark: entry.review, context, place: 'conversation', said: reviewTexts[entry.review.state], fixable: true }))
    case 'Thread':
      return ThreadCard(h, { thread: entry.thread, context, onItsLine: false })
  }
}

const comment: ReviewField = { _tag: 'Comment' }

const Composer = (h: ReviewH, context: ReviewContext) =>
  context.permissions.comment
    ? ReviewFieldForm(h, {
        field: comment,
        review: context.review,
        text: fieldTextOf(context.review, comment) ?? '',
        label: 'Comment on the pull request',
        placeholder: 'Leave a comment',
        submit: 'Comment',
        submitting: 'Commenting…',
        closes: false,
      })
    : h.p.class(panelClasses.note).children('You cannot comment here: the conversation is locked, or the repository is archived.')

const ToTheDiff = (h: ReviewH, keptComments: number) =>
  h.div.class(styles.line).children(
    keptComments > 0 &&
      h.span
        .attr('data-pr-kept-comments', String(keptComments))
        .children(`${keptComments} ${keptComments === 1 ? 'comment is' : 'comments are'} waiting for your review to be submitted.`),
    h.button
      .attr('type', 'button')
      .class(buttonClasses.secondarySm)
      .on('click', PullRequestDetailPanelMessage.SelectedView({ view: 'files' }))
      .children('Review the changes'),
  )

export const Conversation = (h: ReviewH, display: ActivityDisplay, context: ReviewContext) => {
  const section = h.section.class(styles.conversation).attr('aria-label', 'Conversation')
  if (display._tag === 'Loading') {
    return section.children(PanelParts.loading(h, { label: 'Loading the conversation', rows: 6, marker: 'data-pr-conversation-loading' }))
  }
  if (display._tag === 'Failed') {
    return section.children(PanelParts.error(h, { message: `The conversation could not be read: ${display.message}` }))
  }
  const { activity } = display
  const entries = conversationEntriesOf(activity)
  return section.children(
    display.refetchFailure !== null && PanelParts.error(h, { message: `The conversation could not be read again: ${display.refetchFailure}` }),
    ReactionBar(h, { subjectId: null, reactions: activity.reactions, context }),
    activity.truncated &&
      h.p.class(panelClasses.note).children('This conversation is longer than PR Cockpit reads. Open the pull request on its forge to see the rest.'),
    entries.length === 0 ? h.p.class(panelClasses.note).children('Nobody has commented yet.') : entries.map(entry => Entry(h, entry, context)),
    Composer(h, context),
    activity.permissions.verdicts.length > 0 && ToTheDiff(h, context.review.drafts.comments.length),
  )
}
