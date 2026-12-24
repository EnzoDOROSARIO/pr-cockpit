import { iconMasks } from '@notrecode/web-plugin/icons'
import { anchorLabel, anchorReaching, anchorSpanIn, diffLineRefOf, quotedLinesAt } from '../../domain/diff-placement.ts'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import type { PatchHunk, PatchLine } from '../../domain/unified-patch.ts'
import { css } from '../design/css.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import type { LineField } from './pull-request-review-message.ts'
import { reviewing } from './review-context.ts'
import type { ReviewH } from './review-context.ts'

const styles = {
  button: css.class({
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: 0,
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    width: '10ch',
    padding: 0,
    borderWidth: '0',
    backgroundColor: 'transparent',
    color: 'accent-ink',
    cursor: 'pointer',
    '& > span': { opacity: 0 },
    '&:hover > span': { opacity: 1 },
    '&:focus-visible > span': { opacity: 1 },
  }),
}

const stretchTo = (hunk: PatchHunk, field: LineField, ref: ReviewAnchor['end']): ReviewMessage | null => {
  const to = anchorReaching(hunk.lines, field.anchor, ref)
  const quote = to === null ? null : quotedLinesAt([hunk], to)
  return to === null || quote === null ? null : ReviewMessage.StretchedLines({ from: field.anchor, to, quote })
}

/**
 * Over a line's numbers: opens a comment on it, or with Shift makes the comment being written in the same hunk reach
 * it. `writing` holds the new comments open in this file, last opened last.
 */
export const LineCommentButton = (
  h: ReviewH,
  options: { readonly path: string; readonly hunk: PatchHunk; readonly line: PatchLine; readonly writing: ReadonlyArray<LineField> },
) => {
  const { path, hunk, line } = options
  const ref = diffLineRefOf(line)
  if (ref === null) {
    return null
  }
  const anchor: ReviewAnchor = { path, start: null, end: ref }
  const near = options.writing.findLast(field => anchorSpanIn(hunk.lines, field.anchor) !== null)
  // Read on the click: quoting each line of a long diff at every drawing would be slow.
  const clicked = (shift: boolean) => {
    const stretch = shift && near !== undefined ? stretchTo(hunk, near, ref) : null
    const quote = quotedLinesAt([hunk], anchor)
    return stretch !== null || quote === null ? stretch : ReviewMessage.OpenedField({ field: { _tag: 'Line', anchor, quote }, text: '' })
  }
  return h.button
    .attr('type', 'button')
    .class(styles.button)
    .attr('aria-label', `Comment on ${anchorLabel(anchor)}`)
    .on('click', ({ shift }) => {
      const message = clicked(shift)
      return message === null ? undefined : reviewing(message)
    })
    .children(h.span.class(iconMasks.plus).attr('aria-hidden', 'true'))
}
