import type { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { Highlight } from '@notrecode/web-plugin/highlight'
import { panelClasses, PanelParts } from '@notrecode/web-plugin/panel'
import { initiallyOpenPaths, missingPatchReasonOf } from '../../domain/pull-request-files.ts'
import type { PullRequestFile, PullRequestFiles } from '../../domain/pull-request-files.ts'
import { parseUnifiedPatch } from '../../domain/unified-patch.ts'
import type { PatchLine } from '../../domain/unified-patch.ts'
import { LineCounts } from '../components/pull-request-meta.ts'
import { css } from '../design/css.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { tokensOfLine } from './pull-request-file-tones.ts'
import type { FileTones, LineTokens, PullRequestFileTones } from './pull-request-file-tones.ts'

type H = Html.H<PullRequestDetailPanelMessage>

export type FilesDisplay =
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Found'; readonly files: PullRequestFiles; readonly refetchFailure: string | null }
  | { readonly _tag: 'Failed'; readonly message: string }

/** What the person opened (`true`) or folded (`false`), by path; every other file is as `initiallyOpenPaths` has it. */
export type FileFolds = Readonly<Record<string, boolean>>

const styles = {
  files: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }),
  toolbar: css.class({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, color: 'fg-muted', fontSize: 'sm' }),
  file: css.class({
    minWidth: 0,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    overflow: 'hidden',
  }),
  fileHeading: css.class({ margin: 0, fontSize: 'sm', fontWeight: 'normal' }),
  fileHead: css.class({
    display: 'flex',
    alignItems: 'center',
    gap: 0.75,
    width: '100%',
    minWidth: 0,
    paddingBlock: 0.75,
    paddingInline: 1,
    borderWidth: '0',
    backgroundColor: 'bg-muted',
    color: 'fg',
    fontSize: 'sm',
    textAlign: 'start',
    cursor: 'pointer',
    _hover: { backgroundColor: 'bg-hover' },
  }),
  filePath: css.class({ flex: '1 1 0', minWidth: 0, fontFamily: 'mono', fontSize: 'xs', overflowWrap: 'anywhere' }),
  previousPath: css.class({ color: 'fg-muted' }),
  patch: css.class({ fontFamily: 'mono', fontSize: 'xs', lineHeight: 'code' }),
  hunkHeader: css.class({ paddingBlock: 0.25, paddingInline: 1, backgroundColor: 'accent-subtle', color: 'fg-muted', overflowWrap: 'anywhere' }),
  line: css.class({
    display: 'grid',
    gridTemplateColumns: '5ch 5ch 2ch minmax(0, 1fr)',
    '&[data-diff-line="added"]': { backgroundColor: 'success-subtle' },
    '&[data-diff-line="removed"]': { backgroundColor: 'danger-subtle' },
    '&[data-diff-line="note"]': { color: 'fg-subtle', fontStyle: 'italic' },
  }),
  lineNumber: css.class({ paddingInlineEnd: 0.5, color: 'fg-subtle', textAlign: 'end', fontVariantNumeric: 'tabular-nums', userSelect: 'none' }),
  sign: css.class({ textAlign: 'center', userSelect: 'none' }),
  text: css.class({ minWidth: 0, paddingInlineEnd: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
  note: css.class({ margin: 0, paddingBlock: 1, paddingInline: 1.25, color: 'fg-muted', fontSize: 'sm' }),
}

const signs = { added: '+', removed: '−', context: '', note: '' } as const satisfies Record<PatchLine['kind'], string>

/** A line's text in the highlighter's colours, or plain when it has no tokens that still spell it. */
const LineText = <M>(h: Html.H<M>, line: PatchLine, tokens: LineTokens | null) =>
  tokens === null
    ? line.text
    : tokens.map(token =>
        token.tone === null ? token.text : h.span.class(Highlight.toneClasses[token.tone]).attr('data-tone', token.tone).children(token.text),
      )

const DiffLine = <M>(h: Html.H<M>, line: PatchLine, index: number, tones: FileTones | undefined) =>
  h.div
    .key(String(index))
    .class(styles.line)
    .attr('data-diff-line', line.kind)
    .children(
      h.span.class(styles.lineNumber).children(line.oldLine === null ? '' : String(line.oldLine)),
      h.span.class(styles.lineNumber).children(line.newLine === null ? '' : String(line.newLine)),
      h.span.class(styles.sign).children(signs[line.kind]),
      h.span
        .class(styles.text)
        .attr('data-diff-text', '')
        .children(LineText(h, line, tokensOfLine(tones, line))),
    )

const missingPatchTexts = {
  'too-large': 'This diff is too large to show here. Open the pull request on its forge to read it.',
  'moved-unchanged': 'Moved without changes.',
  'no-text': 'No text changes to show: a binary file, an empty file or a mode change.',
} as const satisfies Record<ReturnType<typeof missingPatchReasonOf>, string>

const FilePatch = <M>(h: Html.H<M>, file: PullRequestFile, tones: FileTones | undefined) =>
  file.patch === null
    ? h.p.class(styles.note).attr('data-diff-missing', missingPatchReasonOf(file)).children(missingPatchTexts[missingPatchReasonOf(file)])
    : h.div
        .class(styles.patch)
        .attr('data-diff-patch', '')
        .children(
          parseUnifiedPatch(file.patch).map((hunk, index) =>
            h.div.key(String(index)).children(
              h.div.class(styles.hunkHeader).attr('data-diff-hunk', '').children(hunk.header),
              hunk.lines.map((line, lineIndex) => DiffLine(h, line, lineIndex, tones)),
            ),
          ),
        )

const ChangedFile = (h: H, file: PullRequestFile, open: boolean, tones: FileTones | undefined) =>
  h.section
    .key(file.path)
    .class(styles.file)
    .attr('aria-label', file.path)
    .attr('data-diff-file', file.path)
    .children(
      h.h3.class(styles.fileHeading).children(
        h.button
          .attr('type', 'button')
          .class(styles.fileHead)
          .attr('aria-expanded', open ? 'true' : 'false')
          .on('click', PullRequestDetailPanelMessage.ToggledFile({ path: file.path, open: !open }))
          .children(
            h.span.class(open ? iconMasks.chevronDown : iconMasks.chevron).attr('aria-hidden', 'true'),
            h.span
              .class(styles.filePath)
              .children(file.previousPath !== null && h.span.class(styles.previousPath).children(`${file.previousPath} → `), file.path),
            file.status !== 'modified' && h.span.class(panelClasses.chip).attr('data-diff-status', file.status).children(file.status),
            LineCounts(h, file),
          ),
      ),
      // Parsed and drawn again only when the file's own answer or its colours change, whatever else the panel renders.
      open && h.lazy(FilePatch, file, tones),
    )

const FilesList = (h: H, files: PullRequestFiles, folds: FileFolds, tones: PullRequestFileTones) => {
  const initiallyOpen = initiallyOpenPaths(files.files)
  const isOpen = (path: string) => folds[path] ?? initiallyOpen.has(path)
  const anyOpen = files.files.some(file => isOpen(file.path))
  return [
    h.div.class(styles.toolbar).children(
      h.span
        .attr('data-pr-files-listed', String(files.files.length))
        .children(
          files.truncated
            ? `The first ${files.files.length} files. Open the pull request on its forge to see the rest.`
            : `${files.files.length} ${files.files.length === 1 ? 'file' : 'files'}`,
        ),
      h.button
        .attr('type', 'button')
        .class(buttonClasses.ghostSm)
        .on('click', PullRequestDetailPanelMessage.ToggledAllFiles({ open: !anyOpen }))
        .children(anyOpen ? 'Collapse all' : 'Expand all'),
    ),
    ...files.files.map(file => ChangedFile(h, file, isOpen(file.path), tones[file.path])),
  ]
}

export const FilesChanged = (h: H, display: FilesDisplay, folds: FileFolds, tones: PullRequestFileTones) =>
  h.section
    .class(styles.files)
    .attr('aria-label', 'Files changed')
    .children(
      display._tag === 'Loading' && PanelParts.loading(h, { label: 'Loading the changed files', rows: 6, marker: 'data-pr-files-loading' }),
      display._tag === 'Failed' && PanelParts.error(h, { message: `The changed files could not be read: ${display.message}` }),
      display._tag === 'Found' &&
        display.refetchFailure !== null &&
        PanelParts.error(h, { message: `The changed files could not be read again: ${display.refetchFailure}` }),
      display._tag === 'Found' &&
        (display.files.files.length === 0 ? h.p.class(styles.note).children('This pull request changes no files.') : FilesList(h, display.files, folds, tones)),
    )
