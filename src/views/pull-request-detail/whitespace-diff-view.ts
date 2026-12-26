import { anchorInHunks, isDiffLineAt } from '../../domain/diff-placement.ts'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import type { PatchHunk } from '../../domain/unified-patch.ts'
import { lastMarkedRowOf, rowMarkedInSpan } from '../../domain/whitespace-changes.ts'
import type { WhitespaceLine } from '../../domain/whitespace-changes.ts'
import { css } from '../design/css.ts'
import { ChosenLinesBar, ChooseLineButton } from '../pull-request-handoff/chosen-lines-view.ts'
import { HunkSpotUnder, hunkRowsReviewOf } from '../pull-request-review/file-review-view.ts'
import type { FileReview } from '../pull-request-review/file-review-view.ts'
import { LineCommentButton } from '../pull-request-review/line-comment-button.ts'
import type { ReviewContext, ReviewH } from '../pull-request-review/review-context.ts'
import { DiffRow } from './diff-row.ts'
import { diffSpotUnderKeyOf } from './diff-focus-refs.ts'
import { tokensOfLine } from './pull-request-file-tones.ts'
import type { FileTones } from './pull-request-file-tones.ts'

const styles = {
  hunkHeader: css.class({
    paddingBlock: 0.25,
    paddingInline: 1,
    backgroundColor: 'accent-subtle',
    color: 'fg-muted',
    overflowWrap: 'anywhere',
  }),
}

export const HunkBlock = (
  h: ReviewH,
  options: {
    readonly hunk: PatchHunk
    readonly hunkIndex: number
    readonly hunks: ReadonlyArray<PatchHunk>
    readonly rows: ReadonlyArray<WhitespaceLine>
    readonly fullRows?: ReadonlyArray<WhitespaceLine>
    readonly hideHeader?: boolean
    readonly filePath: string
    readonly tones: FileTones | undefined
    readonly commentable: boolean
    readonly chooseLines: boolean
    readonly review: FileReview | null
    readonly context: ReviewContext | null
    readonly choiceAnchor: ReviewAnchor | null
    readonly dragActive?: boolean
    readonly choosingLinesActive?: boolean
  },
) => {
  const { hunk, hunks, rows, filePath, tones, commentable, chooseLines, review, context, choiceAnchor } = options
  const fullRows = options.fullRows ?? rows
  const state = review?.context.review ?? context?.review ?? null
  const choosing = state?.choosing ?? null
  const picking = state?.choosingLines ?? null
  const pickingHere = picking !== null && picking.path === filePath
  const dragActive = options.dragActive === true || choosing !== null
  const choosingLinesActive = options.choosingLinesActive === true || picking !== null
  const dragging = choosing !== null && choosing.path === filePath
  const span = choiceAnchor === null ? null : anchorInHunks([hunk], choiceAnchor)
  const endsOnOld = choiceAnchor?.end.side === 'old'
  const lastChosenRow = span === null || choiceAnchor === null ? null : lastMarkedRowOf(fullRows, span, endsOnOld)
  const rowReview = review === null ? null : hunkRowsReviewOf({ review, path: filePath, hunk, hunks, rows })
  return h.div
    .key(`hunk:${options.hunkIndex}`)
    .attr('data-diff-hunk-block', '')
    .children(
      options.hideHeader !== true && h.div.class(styles.hunkHeader).attr('data-diff-hunk', '').children(hunk.header),
      rows.flatMap((entry, rowIndex) => {
        const line = entry.drawnLine
        const chosen = span !== null && choiceAnchor !== null && rowMarkedInSpan(entry, span, endsOnOld)
        const bar =
          span !== null && lastChosenRow === rowIndex && context !== null && choiceAnchor !== null
            ? ChosenLinesBar(h, {
                context,
                hunk,
                anchor: choiceAnchor,
                lines: span.lines.slice(span.first, span.last + 1),
                rows: fullRows,
              })
            : null
        const gutter = commentable
          ? LineCommentButton(h, {
              path: filePath,
              hunk,
              hunks,
              line,
              writing: review?.writing ?? [],
              kept: review?.context.review.drafts.comments.map(comment => comment.anchor) ?? [],
              dragTarget:
                dragging && choosing !== null && entry.hunkLines.some(({ line: hunkLine }) => isDiffLineAt(hunkLine, choosing.to.side, choosing.to.line)),
              picking: pickingHere,
              pickingFieldKey: pickingHere && picking !== null ? picking.fieldKey : null,
              choosingLines: choosingLinesActive,
            })
          : chooseLines
            ? ChooseLineButton(h, { path: filePath, line, chosen })
            : null
        const commented = (rowReview?.commented.has(rowIndex) ?? false) || chosen
        const spot = rowReview?.spots.get(rowIndex)
        return [
          DiffRow(h, {
            line,
            tokens: tokensOfLine(tones, line),
            commented,
            gutter,
            dragging: dragActive,
            picking: pickingHere,
          }).key(`row:${rowIndex}`),
          ...(bar === null ? [] : [bar]),
          ...(spot === undefined || review === null
            ? []
            : [
                HunkSpotUnder(h, {
                  review,
                  spot,
                  key: `under:${options.hunkIndex}:${rowIndex}`,
                  refKey: diffSpotUnderKeyOf(options.filePath, options.hunkIndex, rowIndex),
                }),
              ]),
        ]
      }),
    )
}
