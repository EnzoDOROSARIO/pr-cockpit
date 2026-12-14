import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { IslandEvents, IslandParams } from '@notrecode/web-plugin'
import type { IslandModule } from '@notrecode/web-plugin'
import { Effect, Schema, Stream } from 'effect'
import { THREAD_PULL_REQUESTS_PANEL_KIND } from '../../../plugin/contracts/pr-cockpit-panels.ts'
import { ThreadPullRequestBadge } from '../../../plugin/domain/current-pull-request.ts'
import { AggregateStateGlyph } from '../components/pull-request-status-icons.ts'
import { css } from '../design/css.ts'
import { threadBadgeUpdates } from './thread-pull-request-badges-feed.ts'

/**
 * The thread list's row badge (`thread.row.badges`): the thread's linked pull requests at a glance, the aggregate state's
 * glyph, the current pull request's `#number`, and `+N` for the other open ones; nothing for a thread without links.
 * The thread list mounts one per row, so it stays cheap: every row follows the page's one badge stream
 * (`threadBadgeUpdates`, no call of its own) and keeps only its own thread's badge.
 *
 * A click asks for the thread's Linked pull requests panel beside (`IslandEvents.OpenPanel`). The thread list hosts
 * row badges without an event handler today, so the page drops it and the press opens the thread like the rest of the
 * row; the header's launcher icon opens the panel.
 */

export const ThreadPullRequestBadgeMessage = UiSchema.TaggedEnum({
  /** The row's thread, as the thread list handed it over (`IslandParams.threadId`). */
  CompletedReadBadgeParams: { threadId: Schema.String },
  /** The badge feed's word on this thread: its badge, or `null` once it has no live link. */
  ReceivedThreadPullRequestBadge: { badge: Schema.NullOr(ThreadPullRequestBadge) },
  /** The badge feed could not be followed: the badge draws nothing rather than a stale state. */
  FailedThreadPullRequestBadges: {},
  ClickedBadge: {},
})
export type ThreadPullRequestBadgeMessage = typeof ThreadPullRequestBadgeMessage.Type

/** Reads the row's thread once: the thread list mounts another badge for another row. */
export class ReadBadgeParams extends Command.Service<ReadBadgeParams>()('pr-cockpit/ReadBadgeParams', {
  args: {},
  success: ThreadPullRequestBadgeMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const params = yield* IslandParams
      return () => Effect.succeed(ThreadPullRequestBadgeMessage.CompletedReadBadgeParams({ threadId: params.threadId ?? '' }))
    }),
  )
}

const ThreadPullRequestBadgeModel = Schema.Struct({
  threadId: Schema.String,
  badge: Schema.NullOr(ThreadPullRequestBadge),
})

/** This thread's badge, live; a feed that fails hides the badge. */
const badgeMessages = (threadId: string) =>
  threadBadgeUpdates(threadId).pipe(
    Stream.map(badge => ThreadPullRequestBadgeMessage.ReceivedThreadPullRequestBadge({ badge })),
    Stream.catchCause(() => Stream.make(ThreadPullRequestBadgeMessage.FailedThreadPullRequestBadges())),
  )

/** How the badge names a state in its label. */
const stateWords: Readonly<Record<ThreadPullRequestBadge['state'], string>> = {
  open: 'open',
  draft: 'draft',
  merged: 'merged',
  closed: 'closed',
  unknown: 'waiting for forge state',
}

/** The badge's accessible name and tooltip: `Pull request #12, open: Add the merge queue, 2 more open`. */
export const describeThreadPullRequestBadge = (badge: ThreadPullRequestBadge): string =>
  [
    `Pull request #${badge.pullRequest.number}, ${stateWords[badge.state]}${badge.title === null ? '' : `: ${badge.title}`}`,
    badge.otherOpenCount > 0 && `${badge.otherOpenCount} more open`,
  ]
    .filter(part => part !== false)
    .join(', ')

const styles = {
  /** A quiet chip beside the row's title: the title keeps the row's width, the words live in the label and tooltip. */
  badge: css.class({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.5,
    flex: 'none',
    paddingInline: 0.5,
    borderRadius: 'full',
    color: 'fg-muted',
    fontSize: 'xs',
    fontVariantNumeric: 'tabular-nums',
    lineHeight: 'snug',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
  }),
  more: css.class({ color: 'fg-subtle' }),
}

const ThreadPullRequestBadgeDef = Html.component({
  name: 'ThreadPullRequestBadge',
  model: ThreadPullRequestBadgeModel,
  message: ThreadPullRequestBadgeMessage,
  events: IslandEvents,
})

export const ThreadPullRequestBadgeNoDeps = ThreadPullRequestBadgeDef.make({
  init: $ => $.set({ threadId: '', badge: null }).run(ReadBadgeParams.make()),
  subscriptions: $ => ($.model.threadId === '' ? [] : [Subscription.make('thread-pull-request-badge', $.model.threadId, badgeMessages)]),
  update: {
    CompletedReadBadgeParams: ($, { threadId }) => $.evolve({ threadId }),
    ReceivedThreadPullRequestBadge: ($, { badge }) => $.evolve({ badge }),
    FailedThreadPullRequestBadges: $ => $.evolve({ badge: null }),
    ClickedBadge: $ =>
      $.model.badge === null
        ? $.model
        : $.emit(IslandEvents.OpenPanel({ kind: THREAD_PULL_REQUESTS_PANEL_KIND, params: { threadId: $.model.threadId }, beside: true })),
  },
  view: (h, model) => {
    const { badge } = model
    if (badge === null) {
      return h.span.attr('hidden', '')
    }
    const label = describeThreadPullRequestBadge(badge)
    return h.span
      .class(styles.badge)
      .attr('role', 'img')
      .attr('aria-label', label)
      .attr('data-tip', label)
      .attr('data-thread-pull-request-badge', badge.state)
      .on('click', ThreadPullRequestBadgeMessage.ClickedBadge())
      .children(
        AggregateStateGlyph(h, badge.state),
        `#${badge.pullRequest.number}`,
        badge.otherOpenCount > 0 && h.span.class(styles.more).children(`+${badge.otherOpenCount}`),
      )
  },
})

/** The badge with the Command it runs, reading this row's own params (`local`). */
export const ThreadPullRequestBadgeIsland = ThreadPullRequestBadgeNoDeps.pipe(Component.provide([ReadBadgeParams.layer], { local: true }))

export default { component: ThreadPullRequestBadgeIsland, events: IslandEvents } satisfies IslandModule
