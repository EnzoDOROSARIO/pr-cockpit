import type { Html } from '@effect/ui/html'
import { toneClasses } from '@notrecode/web-plugin/highlight-tones'
import type { PatchLine } from '../../domain/unified-patch.ts'
import { css } from '../design/css.ts'
import type { LineTokens } from './pull-request-file-tones.ts'

const styles = {
  line: css.class({
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: '5ch 5ch 2ch minmax(0, 1fr)',
    '&[data-diff-line="added"]': { backgroundColor: 'success-subtle' },
    '&[data-diff-line="removed"]': { backgroundColor: 'danger-subtle' },
    '&[data-diff-line="note"]': { color: 'fg-subtle', fontStyle: 'italic' },
    // Both attributes, to win over the line kind's own background.
    '&[data-diff-line][data-diff-commented]': { backgroundColor: 'warning-subtle' },
  }),
  lineNumber: css.class({ paddingInlineEnd: 0.5, color: 'fg-subtle', textAlign: 'end', fontVariantNumeric: 'tabular-nums', userSelect: 'none' }),
  sign: css.class({ textAlign: 'center', userSelect: 'none' }),
  text: css.class({ minWidth: 0, paddingInlineEnd: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
}

const signs = { added: '+', removed: '−', context: '', note: '' } as const satisfies Record<PatchLine['kind'], string>

/** A line's text in the highlighter's colours, or plain when it has no tokens that still spell it. */
const LineText = <M>(h: Html.H<M>, line: PatchLine, tokens: LineTokens | null) =>
  tokens === null
    ? line.text
    : tokens.map(token => (token.tone === null ? token.text : h.span.class(toneClasses[token.tone]).attr('data-tone', token.tone).children(token.text)))

/** One line of a diff. `gutter` is drawn over its line numbers; `commented` marks the lines a comment is being written on. */
export const DiffRow = <M>(
  h: Html.H<M>,
  options: {
    readonly line: PatchLine
    readonly tokens: LineTokens | null
    readonly commented: boolean
    readonly gutter: ReturnType<Html.H<M>['button']['children']> | null
  },
) => {
  const { line } = options
  return h.div
    .class(styles.line)
    .attr('data-diff-line', line.kind)
    .attr('data-diff-commented', options.commented ? '' : undefined)
    .children(
      h.span.class(styles.lineNumber).children(line.oldLine === null ? '' : String(line.oldLine)),
      h.span.class(styles.lineNumber).children(line.newLine === null ? '' : String(line.newLine)),
      h.span.class(styles.sign).children(signs[line.kind]),
      h.span
        .class(styles.text)
        .attr('data-diff-text', '')
        .children(LineText(h, line, options.tokens)),
      options.gutter,
    )
}
