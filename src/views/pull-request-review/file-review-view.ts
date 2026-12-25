import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { panelClasses } from '@notrecode/web-plugin/panel'
import { anchorInHunks, anchorLabel, draftStandingAmong, isDiffLineAt } from '../../domain/diff-placement.ts'
import type { DraftStanding } from '../../domain/diff-placement.ts'
import type { ReviewThread } from '../../domain/pull-request-activity.ts'
import { reviewAnchorKey } from '../../domain/pull-request-review.ts'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import type { PatchHunk, PatchLine } from '../../domain/unified-patch.ts'
import { css } from '../design/css.ts'
import { ChosenLinesFieldAction } from '../pull-request-handoff/chosen-lines-view.ts'
import { chosenLinesInFilesOf } from '../pull-request-handoff/chosen-lines-state.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { KeptComment, LineField } from './pull-request-review-message.ts'
import { threadCommentsOf } from './pull-request-review-state.ts'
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

export interface FileReview {
  readonly context: ReviewContext
  readonly byLine: ReadonlyMap<PatchLine, ReviewSpot>
  readonly leftovers: ReviewSpot
  readonly commented: ReadonlySet<PatchLine>
  readonly writing: ReadonlyArray<LineField>
  readonly commentCount: number
  readonly hasMoreComments: boolean
}

const lineFieldsOf = ({ review }: ReviewContext) => review.drafts.texts.flatMap(({ field, text }) => (field._tag === 'Line' ? [{ field, text }] : []))

const linesOf = (hunks: ReadonlyArray<PatchHunk>, anchor: ReviewAnchor): ReadonlyArray<PatchLine> => {
  const found = anchorInHunks(hunks, anchor)
  return found === null ? [] : found.lines.slice(found.first, found.last + 1)
}

export const fileReviewOf = (options: {
  readonly path: string
  readonly hunks: ReadonlyArray<PatchHunk>
  readonly threads: ReadonlyArray<ReviewThread>
  readonly allThreadsRead: boolean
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
      put(linesOf(hunks, comment.anchor).at(-1), { ...nothing, kept: [{ comment, standing: draftStandingAmong(hunks, comment) }] })
    }
  }
  for (const entry of writing) {
    const lines = linesOf(hunks, entry.field.anchor)
    lines.forEach(line => commented.add(line))
    put(lines.at(-1), { ...nothing, writing: [entry] })
  }
  const read = threads.map(thread => threadCommentsOf(thread, context.review))
  const keptKeys = new Set(kept.map(({ anchor }) => reviewAnchorKey(anchor)))
  return {
    context,
    byLine,
    leftovers,
    commented,
    writing: writing.flatMap(({ field }) => (keptKeys.has(reviewAnchorKey(field.anchor)) ? [] : [field])),
    commentCount: kept.length + read.reduce((count, { comments }) => count + comments.length, 0),
    hasMoreComments: !options.allThreadsRead || read.some(({ nextCommentsCursor }) => nextCommentsCursor !== null),
  }
}

export const hasFileReview = (review: FileReview): boolean => review.byLine.size > 0

const isEmptySpot = (spot: ReviewSpot) => spot.threads.length === 0 && spot.kept.length === 0 && spot.writing.length === 0

const standingNotes: Readonly<Record<DraftStanding, string | null>> = {
  placed: null,
  changed: 'These lines or the ones next to them may have changed since you wrote this.',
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
  const chosen = context.facts.diff._tag === 'Read' ? chosenLinesInFilesOf(context.facts.diff.files, field.anchor) : null
  const extra = chosen === null ? null : ChosenLinesFieldAction(h, { context, field, hunk: chosen.hunk, lines: chosen.lines })
  return ReviewFieldForm(h, {
    field,
    context,
    text,
    label: `Comment on ${anchorLabel(field.anchor)}`,
    placeholder: isKept ? '' : 'Write a comment. Shift-click another line number to cover several lines.',
    submit: isKept ? 'Update comment' : 'Add to review',
    submitting: 'Adding…',
    ...(field.anchor.start !== null && { about: `On ${anchorLabel(field.anchor)}` }),
    ...(extra === null ? null : { extra }),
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

export const FileReviewLeftovers = (h: ReviewH, review: FileReview) =>
  !isEmptySpot(review.leftovers) &&
  h.div
    .key('leftovers')
    .class(styles.under)
    .attr('data-diff-leftovers', '')
    .children(Spot(h, review.context, { spot: review.leftovers, onItsLine: false }))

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
