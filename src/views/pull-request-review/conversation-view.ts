import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { panelClasses, PanelParts } from '@notrecode/web-plugin/panel'
import type { ConversationEntry, PullRequestActivity, SubmittedReviewState } from '../../domain/pull-request-activity.ts'
import type { PullRequestDetail } from '../../domain/pull-request-detail.ts'
import type { PullRequestTimelineState } from '../pull-request-timeline/timeline-state.ts'
import { latestTimelineOf, timelineReadFailureOf } from '../pull-request-timeline/timeline-state.ts'
import { conversationTimelineOf } from './conversation-timeline.ts'
import type { ConversationTimelineRow } from './conversation-timeline.ts'
import { TimelineFailureLine, TimelineLoadEarlier, TimelineRow } from './timeline-view.ts'
import { verdictFreshnessOf } from '../../domain/verdict-freshness.ts'
import { BEFORE_LATEST_COMMITS } from '../components/pull-request-status-icons.ts'
import { css } from '../design/css.ts'
import { pullRequestTargetKey } from '../../domain/pull-request-target.ts'
import { ConversationMessage } from '../pull-request-conversation/conversation-message.ts'
import {
  conversationMissingIndex,
  ConversationHiddenLineRef,
  ConversationLoadMore,
  ConversationRemarkRef,
} from '../pull-request-conversation/conversation-load-more.ts'
import type { ConversationLoadState } from '../pull-request-conversation/conversation-load-more.ts'
import {
  cachedConversationEntries,
  conversationEntryDependencyKey,
  conversationEntryKeyOf,
  sharedEntryContextKey,
} from '../pull-request-conversation/conversation-entry-key.ts'
import { ConversationScrollAnchor, conversationScrollLayoutKey } from '../pull-request-conversation/conversation-scroll-anchor.ts'
import { filterConversationEntries, hiddenRemarksSentence } from '../pull-request-conversation/conversation-filter.ts'
import type { ConversationHiddenCounts } from '../pull-request-conversation/conversation-filter.ts'
import type { ConversationState } from '../pull-request-conversation/conversation-state.ts'
import { ConversationToolbar } from '../pull-request-conversation/conversation-toolbar.ts'
import { gotConversationMessage, PullRequestDetailPanelMessage } from '../pull-request-detail/pull-request-detail-panel-message.ts'
import { reviewFieldKey, ReviewMessage } from './pull-request-review-message.ts'
import type { ReviewField } from './pull-request-review-message.ts'
import { fieldTextOf } from './pull-request-review-state.ts'
import { ReactionBar, remarkHasHandoffFeedback, Remark } from './remark-view.ts'
import { reviewCardClasses } from './review-card-style.ts'
import { reviewing } from './review-context.ts'
import type { ActivityDisplay, ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm } from './review-field-view.ts'
import { MaybeSentNotice } from './review-notices.ts'
import { ThreadCard } from './review-thread-view.ts'

const styles = {
  conversation: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 1.5,
    minWidth: 0,
    '& > [data-pr-conversation-toolbar]': { marginBottom: 1 },
  }),
  list: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, margin: 0, padding: 0, listStyle: 'none', minWidth: 0 }),
  listItem: css.class({ minWidth: 0 }),
  entry: css.class({
    paddingTop: 1,
    paddingInline: 1.5,
    paddingBottom: 1.5,
    minWidth: 0,
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 180px',
    _focusVisible: { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '-2px' },
  }),
  entryFocus: css.class({
    minWidth: 0,
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 180px',
    _focusVisible: { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '-2px' },
  }),
  bareEntry: css.class({
    paddingBlock: 0.5,
    paddingInline: 1.5,
    minWidth: 0,
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 120px',
    _focusVisible: { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '-2px' },
  }),
  lost: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.75,
    minWidth: 0,
    paddingBlock: 1,
    paddingInline: 1.5,
    fontFamily: 'sans',
  }),
  lostNote: css.class({ margin: 0, color: 'fg-muted', fontSize: 'xs', overflowWrap: 'anywhere' }),
  lostText: css.class({ margin: 0, color: 'fg', fontSize: 'sm', lineHeight: 'base', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
  lostActions: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }),
  line: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, minWidth: 0 }),
  waitingText: css.class({ color: 'fg-muted', fontSize: 'xs' }),
  toDiffButton: css.class({ marginInlineStart: 'auto' }),
  hiddenLine: css.class({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 0.75,
    minWidth: 0,
    paddingInline: 1.5,
    color: 'fg-muted',
    fontSize: 'sm',
    _focusVisible: { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '-2px' },
  }),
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
        .key(conversationEntryKeyOf(entry))
        .ref(ConversationRemarkRef.at(entry.comment.id))
        .attr('data-pr-conversation-entry', conversationEntryKeyOf(entry))
        .attr('tabindex', '-1')
        .class(`${reviewCardClasses.card} ${styles.entry}`)
        .children(Remark(h, { remark: entry.comment, context, place: 'conversation', said: 'commented', fixable: true }))
    case 'Review': {
      const freshness = verdictFreshnessOf(entry.review, context.newestHeadSha)
      const said = `${reviewTexts[entry.review.state]}${freshness === 'before-latest-commits' ? BEFORE_LATEST_COMMITS : ''}`
      const bare = entry.review.body.trim() === '' && entry.review.reactions.length === 0 && !remarkHasHandoffFeedback(context, entry.review.id)
      return h.div
        .key(conversationEntryKeyOf(entry))
        .ref(ConversationRemarkRef.at(entry.review.id))
        .attr('data-pr-conversation-entry', conversationEntryKeyOf(entry))
        .attr('tabindex', '-1')
        .class(bare ? styles.bareEntry : `${freshness === 'before-latest-commits' ? reviewCardClasses.dashedCard : reviewCardClasses.card} ${styles.entry}`)
        .attr('data-pr-verdict', entry.review.state)
        .attr('data-pr-verdict-freshness', freshness ?? undefined)
        .children(
          Remark(h, {
            remark: entry.review,
            context,
            place: 'conversation',
            said,
            fixable: true,
            verdict: { state: entry.review.state, freshness },
          }),
        )
    }
    case 'Thread':
      return h.div
        .key(conversationEntryKeyOf(entry))
        .ref(ConversationRemarkRef.at(entry.thread.id))
        .attr('data-pr-conversation-entry', conversationEntryKeyOf(entry))
        .attr('tabindex', '-1')
        .class(styles.entryFocus)
        .children(ThreadCard(h, { thread: entry.thread, context, onItsLine: false }))
  }
}

interface MemoizedEntryInput {
  readonly entry: ConversationEntry
  readonly context: ReviewContext
}

const renderMemoizedEntry = (h: ReviewH, input: MemoizedEntryInput) => Entry(h, input.entry, input.context)
const entryMemo = new WeakMap<ConversationEntry, { readonly key: string; readonly input: MemoizedEntryInput }>()

const MemoizedEntry = (h: ReviewH, entry: ConversationEntry, context: ReviewContext, sharedKey: string) => {
  const key = `${sharedKey}|${conversationEntryDependencyKey(entry, context.review, context.reactors)}`
  const held = entryMemo.get(entry)
  if (held !== undefined && held.key === key) {
    return h.lazy(renderMemoizedEntry, held.input)
  }
  const input: MemoizedEntryInput = { entry, context }
  entryMemo.set(entry, { key, input })
  return h.lazy(renderMemoizedEntry, input)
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
      .class(`${reviewCardClasses.dashedCard} ${styles.lost} ${phoneTargets}`)
      .attr('data-pr-lost-reply', threadId)
      .children(
        h.p
          .class(styles.lostNote)
          .children(
            activity.truncated
              ? 'You wrote this reply to a thread that is not among those read here:'
              : 'You wrote this reply to a thread that is no longer in the pull request:',
          ),
        h.p.class(styles.lostText).children(fieldTextOf(context.review, field) ?? ''),
        MaybeSentNotice(h, context, reviewFieldKey(field)),
        h.div.class(styles.lostActions).children(
          h.button
            .attr('type', 'button')
            .class(buttonClasses.ghostSm)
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
        .class(styles.waitingText)
        .attr('data-pr-kept-comments', String(keptComments))
        .children(`${keptComments} ${keptComments === 1 ? 'comment is' : 'comments are'} waiting for your review to be submitted.`),
    h.button
      .attr('type', 'button')
      .class(`${buttonClasses.secondarySm} ${styles.toDiffButton}`)
      .on('click', PullRequestDetailPanelMessage.SelectedView({ view: 'files' }))
      .children('Review the changes'),
  )

const HiddenRemarks = (h: ReviewH, hidden: ConversationHiddenCounts, showAll: boolean) =>
  hidden.total === 0
    ? null
    : h.div
        .class(styles.hiddenLine)
        .ref(ConversationHiddenLineRef)
        .attr('tabindex', '-1')
        .attr('data-pr-conversation-hidden', '')
        .children(
          h.span.attr('data-pr-hidden-sentence', '').children(hiddenRemarksSentence(hidden, showAll)),
          h.button
            .attr('type', 'button')
            .class(buttonClasses.ghostSm)
            .attr('data-pr-show-hidden', '')
            .on('click', gotConversationMessage(ConversationMessage.ToggledShownHiddenRemarks()))
            .children(showAll ? 'Hide them again' : 'Show them'),
        )

export interface ConversationTimelineOptions {
  readonly detail: PullRequestDetail
  readonly timeline: PullRequestTimelineState
}

const rowKeyOf = (row: ConversationTimelineRow): string => {
  if (row._tag === 'Remark') {
    switch (row.entry._tag) {
      case 'Comment':
        return `comment:${row.entry.comment.id}`
      case 'Review':
        return `review:${row.entry.review.id}`
      case 'Thread':
        return `thread:${row.entry.thread.id}`
    }
  }
  if (row._tag === 'Commit') {
    return `commit:${row.commit.id}`
  }
  if (row._tag === 'Commits') {
    return `commits:${row.commits[0]?.id ?? row.at}`
  }
  if (row._tag === 'Labels') {
    return `labels:${row.events[0]?.id ?? row.at}`
  }
  if (row._tag === 'ReviewRequests') {
    return `reviews:${row.events[0]?.id ?? row.at}`
  }
  return `event:${row.event.id}`
}

const isOpenedRow = (row: ConversationTimelineRow): boolean => row._tag === 'Event' && row.event._tag === 'Opened'

export const Conversation = (
  h: ReviewH,
  display: ActivityDisplay,
  context: ReviewContext,
  conversation: ConversationState,
  timelineOptions: ConversationTimelineOptions,
  load: ConversationLoadState,
  depth: number,
) => {
  const base = h.section.class(styles.conversation).attr('aria-label', 'Conversation')
  const section =
    display._tag === 'Found' && typeof document !== 'undefined'
      ? base.onMount(ConversationScrollAnchor({ activity: display.activity, layout: conversationScrollLayoutKey(conversation), depth }))
      : base
  if (display._tag === 'Loading') {
    return section.children(PanelParts.loading(h, { label: 'Loading the conversation', rows: 6, marker: 'data-pr-conversation-loading' }))
  }
  if (display._tag === 'Failed') {
    return section.children(PanelParts.error(h, { message: `The conversation could not be read: ${display.message}` }))
  }
  const { activity } = display
  const entries = cachedConversationEntries(activity)
  const filtered = filterConversationEntries(entries, {
    filters: conversation.choice.filters,
    showAll: conversation.showAll,
    revealed: conversation.revealed,
    touchedHere: conversation.touchedHere,
    review: context.review,
    handoffView: context.handoffView,
  })
  const eventsHidden = conversation.choice.filters.events === true
  const newestFirst = conversation.choice.order === 'newest'
  const timeline = timelineOptions.timeline
  const timelineHeld = latestTimelineOf(timeline)
  const rows = conversationTimelineOf(filtered.entries, timelineOptions.detail, timelineHeld, { events: !eventsHidden, newestFirst })
  const readFailure = timelineReadFailureOf(timeline)
  const hasTimelineEvents = timelineHeld !== null && timelineHeld.events.length > 0
  const showToolbar = entries.length > 0 || hasTimelineEvents || eventsHidden || conversation.menuOpen
  const control = eventsHidden ? null : TimelineLoadEarlier(h, { state: timeline })
  const insertionIndex =
    control === null
      ? -1
      : newestFirst
        ? rows.findLastIndex(row => row._tag !== 'Remark' && !isOpenedRow(row))
        : rows.findIndex(row => row._tag !== 'Remark' && !isOpenedRow(row))
  const controlItem = h.li.key('load-earlier').class(styles.listItem).attr('data-pr-conversation-row', 'load-earlier').children(control)
  const sharedKey = sharedEntryContextKey(context)
  const moreIndex = conversationMissingIndex(activity, rows, conversation.choice.order)
  const moreLine =
    moreIndex === null
      ? null
      : ConversationLoadMore(h, {
          activity,
          load,
          depth,
          pullRequestUrl: context.pullRequestUrl,
          panelKey: pullRequestTargetKey(context.pullRequest),
        })
  const moreItem = moreLine === null ? null : h.li.key('load-more').class(styles.listItem).attr('data-pr-conversation-row', 'load-more').children(moreLine)
  const rowItems = rows.flatMap((row, index) => {
    const content =
      row._tag === 'Remark'
        ? MemoizedEntry(h, row.entry, context, sharedKey)
        : TimelineRow(h, row, context, { startAtIcon: index === 0, endAtIcon: index === rows.length - 1 })
    const item = h.li
      .key(rowKeyOf(row))
      .class(styles.listItem)
      .attr('data-pr-conversation-anchor', rowKeyOf(row))
      .attr('data-pr-conversation-row', row._tag === 'Event' ? row.event._tag : row._tag)
      .children(content)
    return [
      ...(!newestFirst && insertionIndex === index ? [controlItem] : []),
      ...(moreItem !== null && moreIndex === index ? [moreItem] : []),
      item,
      ...(newestFirst && insertionIndex === index ? [controlItem] : []),
    ]
  })
  const allRowItems = [
    ...rowItems,
    ...(control !== null && insertionIndex < 0 ? [controlItem] : []),
    ...(moreItem !== null && moreIndex !== null && moreIndex >= rows.length ? [moreItem] : []),
  ]
  return section.children(
    display.refetchFailure !== null && PanelParts.error(h, { message: `The conversation could not be read again: ${display.refetchFailure}` }),
    showToolbar && ConversationToolbar(h, { state: conversation }),
    readFailure !== null && !eventsHidden && TimelineFailureLine(h, { message: readFailure }),
    ReactionBar(h, { subjectId: null, reactions: activity.reactions, context }),
    newestFirst && Composer(h, context),
    HiddenRemarks(h, filtered.hidden, conversation.showAll),
    entries.length === 0 && moreItem === null && h.p.class(panelClasses.note).children('Nobody has commented yet.'),
    allRowItems.length > 0 && h.ol.class(styles.list).attr('aria-label', 'Conversation timeline').children(allRowItems),
    LostReplies(h, activity, context),
    !newestFirst && Composer(h, context),
    activity.permissions.verdicts.length > 0 && ToTheDiff(h, context.review.drafts.comments.length),
  )
}
