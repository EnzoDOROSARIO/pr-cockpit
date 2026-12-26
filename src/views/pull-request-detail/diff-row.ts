import type { Html } from '@effect/ui/html'
import { toneClasses } from '@notrecode/web-plugin/highlight-tones'
import { diffLineRefOf } from '../../domain/diff-placement.ts'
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
    '&[data-diff-commented]::before': {
      content: '""',
      position: 'absolute',
      inset: 0,
      backgroundColor: 'accent',
      opacity: 0.1,
      pointerEvents: 'none',
    },
    '&[data-diff-line="added"][data-diff-commented]::before': { insetInlineEnd: 'calc(100% - 10ch)' },
    '&[data-diff-line="removed"][data-diff-commented]::before': { insetInlineEnd: 'calc(100% - 10ch)' },
    '&[data-diff-commented]::after': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInlineStart: 0,
      width: '3px',
      backgroundColor: 'accent',
      pointerEvents: 'none',
    },
    '&[data-diff-commented] [data-diff-number]': { color: 'fg' },
    '&[data-diff-picking] [data-diff-number]': { backgroundColor: 'accent-subtle' },
  }),
  lineHover: css.class({
    _hover: {
      '& [data-diff-number]': { color: 'fg' },
      '& [data-pr-line-button] > span': { opacity: 1 },
    },
  }),
  lineNumber: css.class({ paddingInlineEnd: 0.5, color: 'fg-subtle', textAlign: 'end', fontVariantNumeric: 'tabular-nums', userSelect: 'none' }),
  sign: css.class({ textAlign: 'center', userSelect: 'none' }),
  text: css.class({ minWidth: 0, paddingInlineEnd: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
}

const signs = { added: '+', removed: '−', context: '', note: '' } as const satisfies Record<PatchLine['kind'], string>

const stripBom = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text)

const LineText = <M>(h: Html.H<M>, line: PatchLine, tokens: LineTokens | null) => {
  const text = stripBom(line.text)
  if (tokens === null) {
    return text
  }
  let stripped = false
  const displayTokens = tokens.map(token => {
    if (stripped || token.text === '') {
      return token
    }
    stripped = true
    return { ...token, text: stripBom(token.text) }
  })
  return displayTokens.map(token =>
    token.tone === null ? token.text : h.span.class(toneClasses[token.tone]).attr('data-tone', token.tone).children(token.text),
  )
}

export const DiffRow = <M>(
  h: Html.H<M>,
  options: {
    readonly line: PatchLine
    readonly tokens: LineTokens | null
    readonly commented: boolean
    readonly gutter: ReturnType<Html.H<M>['button']['children']> | null
    readonly dragging?: boolean
    readonly picking?: boolean
  },
) => {
  const { line } = options
  const ref = diffLineRefOf(line)
  return h.div
    .class(options.dragging === true ? styles.line : `${styles.line} ${styles.lineHover}`)
    .attr('data-diff-line', line.kind)
    .attr('data-diff-commented', options.commented ? '' : undefined)
    .attr('data-diff-row', ref === null ? undefined : '')
    .attr('data-diff-row-side', ref?.side)
    .attr('data-diff-row-line', ref === null ? undefined : String(ref.line))
    .attr('data-diff-picking', options.picking === true ? '' : undefined)
    .children(
      h.span
        .class(styles.lineNumber)
        .attr('data-diff-number', '')
        .attr('data-diff-number-side', 'old')
        .children(line.oldLine === null ? '' : String(line.oldLine)),
      h.span
        .class(styles.lineNumber)
        .attr('data-diff-number', '')
        .attr('data-diff-number-side', 'new')
        .children(line.newLine === null ? '' : String(line.newLine)),
      h.span.class(styles.sign).attr('data-diff-sign', '').children(signs[line.kind]),
      h.span
        .class(styles.text)
        .attr('data-diff-text', '')
        .children(LineText(h, line, options.tokens)),
      options.gutter,
    )
}
