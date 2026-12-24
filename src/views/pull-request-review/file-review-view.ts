import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { anchorLabel, anchorSpanIn, isDiffLineAt } from '../../domain/diff-placement.ts'
import type { DraftStanding } from '../../domain/diff-placement.ts'
import type { ReviewThread } from '../../domain/pull-request-activity.ts'
import { reviewAnchorKey } from '../../domain/pull-request-review.ts'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import type { PatchHunk, PatchLine } from '../../domain/unified-patch.ts'
import { css } from '../design/css.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { KeptComment, LineField } from './pull-request-review-message.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'
import { ReviewFieldForm } from './review-field-view.ts'
import { ThreadCard } from './review-thread-view.ts'

const styles = {
  under: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 1,
    minWidth: 0,
    paddingBlock: 1,
    paddingInline: 1.25,
    borderBlockWidth: '1px',
    borderBlockStyle: 'solid',
    borderBlockColor: 'border',
    backgroundColor: 'bg-sidebar',
    fontFamily: 'sans',
    fontSize: 'sm',
  }),
  kept: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.75,
    minWidth: 0,
    padding: 1,
    borderWidth: '1px',
    borderStyle: 'dashed',
    borderColor: 'border-strong',
    borderRadius: 'md',
    backgroundColor: 'bg',
  }),
  row: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, color: 'fg-muted' }),
  body: css.class({ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
  warning: css.class({ margin: 0, color: 'warning-ink' }),
}

/** What the review holds under one line, or away from any. */
interface ReviewSpot {
  readonly threads: ReadonlyArray<ReviewThread>
  readonly kept: ReadonlyArray<{ readonly comment: KeptComment; readonly standing: DraftStanding }>
  readonly writing: ReadonlyArray<{ readonly field: LineField; readonly text: string }>
}

const nothing: ReviewSpot = { threads: [], kept: [], writing: [] }

const mergedSpots = (left: ReviewSpot, right: ReviewSpot): ReviewSpot => ({
  threads: [...left.threads, ...right.threads],
  kept: [...left.kept, ...right.kept],
  writing: [...left.writing, ...right.writing],
})

/** One file's part of the review, placed on the lines of its diff. */
export interface FileReview {
  readonly context: ReviewContext
  readonly byLine: ReadonlyMap<PatchLine, ReviewSpot>
  readonly leftovers: ReviewSpot
  /** The lines a comment is being written on. */
  readonly commented: ReadonlySet<PatchLine>
  /** The comments being written that are not kept yet: Shift can still stretch them. */
  readonly writing: ReadonlyArray<LineField>
  /** Its threads and the kept comments. */
  readonly count: number
}

const lineFieldsOf = ({ review }: ReviewContext) => review.drafts.texts.flatMap(({ field, text }) => (field._tag === 'Line' ? [{ field, text }] : []))

/** The line a comment on `anchor` stands under, with every line it covers. */
const linesOf = (hunks: ReadonlyArray<PatchHunk>, anchor: ReviewAnchor): ReadonlyArray<PatchLine> => {
  for (const { lines } of hunks) {
    const span = anchorSpanIn(lines, anchor)
    if (span !== null) {
      return lines.slice(span.first, span.last + 1)
    }
  }
  return []
}

export const fileReviewOf = (options: {
  readonly path: string
  readonly hunks: ReadonlyArray<PatchHunk>
  readonly threads: ReadonlyArray<ReviewThread>
  readonly context: ReviewContext
}): FileReview => {
  const { path, hunks, context } = options
  const byLine = new Map<PatchLine, ReviewSpot>()
  const commented = new Set<PatchLine>()
  let leftovers = nothing
  const put = (line: PatchLine | undefined, spot: ReviewSpot) => {
    if (line === undefined) {
      leftovers = mergedSpots(leftovers, spot)
    } else {
      byLine.set(line, mergedSpots(byLine.get(line) ?? nothing, spot))
    }
  }
  const threads = options.threads.filter(thread => thread.path === path)
  for (const thread of threads) {
    const { line: number, side } = thread
    const line = number === null || thread.isOutdated ? undefined : hunks.flatMap(hunk => hunk.lines).find(each => isDiffLineAt(each, side, number))
    put(line, { ...nothing, threads: [thread] })
  }
  const writing = lineFieldsOf(context).filter(({ field }) => field.anchor.path === path)
  const openKeys = new Set(writing.map(({ field }) => reviewAnchorKey(field.anchor)))
  const kept = context.review.drafts.comments.filter(comment => comment.anchor.path === path)
  for (const comment of kept) {
    if (!openKeys.has(reviewAnchorKey(comment.anchor))) {
      const line = linesOf(hunks, comment.anchor).at(-1)
      const standing = line === undefined ? 'missing' : line.text === comment.quote ? 'placed' : 'changed'
      put(line, { ...nothing, kept: [{ comment, standing }] })
    }
  }
  for (const entry of writing) {
    const lines = linesOf(hunks, entry.field.anchor)
    lines.forEach(line => commented.add(line))
    put(lines.at(-1), { ...nothing, writing: [entry] })
  }
  const keptKeys = new Set(kept.map(({ anchor }) => reviewAnchorKey(anchor)))
  return {
    context,
    byLine,
    leftovers,
    commented,
    writing: writing.flatMap(({ field }) => (keptKeys.has(reviewAnchorKey(field.anchor)) ? [] : [field])),
    count: threads.length + kept.length,
  }
}

export const hasFileReview = (review: FileReview): boolean => review.byLine.size > 0

const isEmptySpot = (spot: ReviewSpot) => spot.threads.length === 0 && spot.kept.length === 0 && spot.writing.length === 0

const standingNotes: Readonly<Record<DraftStanding, string | null>> = {
  placed: null,
  changed: 'This line changed since you wrote this.',
  missing: 'The diff no longer shows these lines, so this cannot be sent: copy what you need, then remove it.',
}

const KeptCommentCard = (h: ReviewH, comment: KeptComment, standing: DraftStanding) => {
  const { anchor, body, quote } = comment
  const place = anchorLabel(anchor)
  const note = standingNotes[standing]
  return h.article
    .key(`kept:${reviewAnchorKey(anchor)}`)
    .class(styles.kept)
    .attr('aria-label', `Your comment on ${place}, not sent yet`)
    .attr('data-pr-kept-comment', standing)
    .children(
      h.div.class(styles.row).children(
        h.span.class(panelClasses.chip).children('Not sent yet'),
        h.span.children(`On ${place}`),
        standing !== 'missing' &&
          h.button
            .attr('type', 'button')
            .class(buttonClasses.ghostXs)
            .on('click', reviewing(ReviewMessage.OpenedField({ field: { _tag: 'Line', anchor, quote }, text: body })))
            .children('Edit'),
        h.button
          .attr('type', 'button')
          .class(buttonClasses.ghostXs)
          .on('click', reviewing(ReviewMessage.RemovedKeptComment({ anchor })))
          .children('Remove'),
      ),
      note !== null && h.p.class(styles.warning).children(note),
      h.p.class(styles.body).children(body),
    )
}

const LineCommentForm = (h: ReviewH, context: ReviewContext, field: LineField, text: string) => {
  const key = reviewAnchorKey(field.anchor)
  const isKept = context.review.drafts.comments.some(({ anchor }) => reviewAnchorKey(anchor) === key)
  return ReviewFieldForm(h, {
    field,
    review: context.review,
    text,
    label: `Comment on ${anchorLabel(field.anchor)}`,
    placeholder: isKept ? '' : 'Write a comment. Shift-click another line number to cover several lines.',
    submit: isKept ? 'Update comment' : 'Add to review',
    submitting: 'Adding…',
    ...(field.anchor.start !== null && { about: `On ${anchorLabel(field.anchor)}` }),
    closes: true,
  }).key(`writing:${key}`)
}

const Spot = (h: ReviewH, context: ReviewContext, options: { readonly spot: ReviewSpot; readonly onItsLine: boolean }) => {
  const { spot, onItsLine } = options
  return [
    ...spot.threads.map(thread => ThreadCard(h, { thread, context, onItsLine })),
    ...spot.kept.map(({ comment, standing }) => KeptCommentCard(h, comment, standing)),
    ...spot.writing.map(({ field, text }) => LineCommentForm(h, context, field, text)),
  ]
}

/** The threads, kept comments and open form that stand under `line`. */
export const UnderLine = (h: ReviewH, review: FileReview, line: PatchLine) => {
  const spot = review.byLine.get(line)
  return (
    spot !== undefined &&
    h.div
      .key(`under:${line.oldLine ?? ''}:${line.newLine ?? ''}`)
      .class(styles.under)
      .attr('data-diff-under-line', '')
      .children(Spot(h, review.context, { spot, onItsLine: true }))
  )
}

/** The file's threads and drafts whose lines its diff does not show. */
export const FileReviewLeftovers = (h: ReviewH, review: FileReview) =>
  !isEmptySpot(review.leftovers) &&
  h.div
    .key('leftovers')
    .class(styles.under)
    .attr('data-diff-leftovers', '')
    .children(Spot(h, review.context, { spot: review.leftovers, onItsLine: false }))

/** What the person wrote on files the pull request no longer changes, so that none of it is out of reach. */
export const DraftsOffTheDiff = (h: ReviewH, paths: ReadonlySet<string>, context: ReviewContext) => {
  const kept = context.review.drafts.comments.filter(({ anchor }) => !paths.has(anchor.path))
  const writing = lineFieldsOf(context).filter(({ field }) => !paths.has(field.anchor.path))
  const spot: ReviewSpot = { threads: [], kept: kept.map(comment => ({ comment, standing: 'missing' as const })), writing }
  return (
    !isEmptySpot(spot) &&
    h.section
      .key('drafts-off-the-diff')
      .class(styles.under)
      .attr('aria-label', 'Your comments on files no longer in this diff')
      .children(h.p.class(panelClasses.note).children('Your comments on files this diff no longer shows:'), ...Spot(h, context, { spot, onItsLine: false }))
  )
}
