import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { panelClasses, PanelParts } from '@notrecode/web-plugin/panel'
import { conversationEntriesOf } from '../../domain/pull-request-activity.ts'
import type { ConversationEntry, PullRequestActivity, SubmittedReviewState } from '../../domain/pull-request-activity.ts'
import { verdictFreshnessOf } from '../../domain/verdict-freshness.ts'
import { BEFORE_LATEST_COMMITS } from '../components/pull-request-status-icons.ts'
import { css } from '../design/css.ts'
import { PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { reviewFieldKey, ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf } from './pull-request-review-state.ts'
import { ReactionBar, Remark } from './remark-view.ts'
import { reviewing } from './review-context.ts'
import type { ActivityDisplay, ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm } from './review-field-view.ts'
import { DraftStorageNotices, MaybeSentNotice } from './review-notices.ts'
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
    '&[data-pr-verdict="approved"][data-pr-verdict-freshness="current"]': { borderColor: 'success' },
    '&[data-pr-verdict="changes-requested"][data-pr-verdict-freshness="current"]': { borderColor: 'danger' },
    '&[data-pr-verdict-freshness="before-latest-commits"]': { borderStyle: 'dashed', borderColor: 'border-strong' },
  }),
  lost: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.75,
    padding: 1.25,
    borderWidth: '1px',
    borderStyle: 'dashed',
    borderColor: 'border-strong',
    borderRadius: 'md',
    minWidth: 0,
    fontSize: 'sm',
  }),
  lostText: css.class({ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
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
    case 'Review': {
      const freshness = verdictFreshnessOf(entry.review, context.newestHeadSha)
      const said = `${reviewTexts[entry.review.state]}${freshness === 'before-latest-commits' ? BEFORE_LATEST_COMMITS : ''}`
      return h.div
        .key(`review:${entry.review.id}`)
        .class(styles.entry)
        .attr('data-pr-verdict', entry.review.state)
        .attr('data-pr-verdict-freshness', freshness ?? undefined)
        .children(Remark(h, { remark: entry.review, context, place: 'conversation', said, fixable: true }))
    }
    case 'Thread':
      return ThreadCard(h, { thread: entry.thread, context, onItsLine: false })
  }
}

const comment: ReviewField = { _tag: 'Comment' }

const Composer = (h: ReviewH, context: ReviewContext) =>
  context.permissions.comment
    ? ReviewFieldForm(h, {
        field: comment,
        context,
        text: fieldTextOf(context.review, comment) ?? '',
        label: 'Comment on the pull request',
        placeholder: 'Leave a comment',
        submit: 'Comment',
        submitting: 'Commenting…',
        closes: false,
      })
    : [
        h.p.class(panelClasses.note).children('You cannot comment here: the conversation is locked, or the repository is archived.'),
        MaybeSentNotice(h, context, reviewFieldKey(comment)),
      ]

/** Replies written to threads the conversation does not have: without this, they would be kept and out of reach. */
const LostReplies = (h: ReviewH, activity: PullRequestActivity, context: ReviewContext) => {
  const { texts, unanswered } = context.review.drafts
  const known = new Set(activity.threads.map(({ id }) => id))
  const threadIds = new Set([
    ...texts.flatMap(({ field }) => (field._tag === 'Reply' ? [field.threadId] : [])),
    ...unanswered.flatMap(write => (write._tag === 'Reply' ? [write.threadId] : [])),
  ])
  return [...threadIds].flatMap(threadId => {
    if (known.has(threadId)) {
      return []
    }
    const field: ReviewField = { _tag: 'Reply', threadId }
    return h.div
      .key(`lost-reply:${threadId}`)
      .class(styles.lost)
      .attr('data-pr-lost-reply', threadId)
      .children(
        h.p
          .class(panelClasses.note)
          .children(
            activity.truncated
              ? 'You wrote this reply to a thread that is not among those read here:'
              : 'You wrote this reply to a thread that is no longer in the pull request:',
          ),
        h.p.class(styles.lostText).children(fieldTextOf(context.review, field) ?? ''),
        MaybeSentNotice(h, context, reviewFieldKey(field)),
        h.div.children(
          h.button
            .attr('type', 'button')
            .class(buttonClasses.secondarySm)
            .on('click', reviewing(ReviewMessage.ClosedField({ field })))
            .children('Discard'),
        ),
      )
  })
}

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
    DraftStorageNotices(h, context.review),
    ReactionBar(h, { subjectId: null, reactions: activity.reactions, context }),
    activity.truncated &&
      h.p.class(panelClasses.note).children('This conversation is longer than PR Cockpit reads. Open the pull request on its forge to see the rest.'),
    entries.length === 0 ? h.p.class(panelClasses.note).children('Nobody has commented yet.') : entries.map(entry => Entry(h, entry, context)),
    LostReplies(h, activity, context),
    Composer(h, context),
    activity.permissions.verdicts.length > 0 && ToTheDiff(h, context.review.drafts.comments.length),
  )
}
