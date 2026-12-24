import { Schema } from 'effect'
import type { DiffSide } from './pull-request-activity.ts'
import type { PullRequestFile } from './pull-request-files.ts'
import type { DiffLineRef, ReviewAnchor } from './pull-request-review.ts'
import { parseUnifiedPatch } from './unified-patch.ts'
import type { PatchHunk, PatchLine } from './unified-patch.ts'

/** Where a comment on this line goes: a removed line is on the old side, any other on the new one, git's own notes nowhere. */
export const diffLineRefOf = (line: PatchLine): DiffLineRef | null => {
  if (line.newLine !== null) {
    return { side: 'new', line: line.newLine }
  }
  return line.oldLine === null ? null : { side: 'old', line: line.oldLine }
}

/** Whether the line is number `number` on that side; an unchanged line is on both. */
export const isDiffLineAt = (line: PatchLine, side: DiffSide, number: number): boolean => (side === 'old' ? line.oldLine : line.newLine) === number

const indexOfRef = (lines: ReadonlyArray<PatchLine>, ref: DiffLineRef): number => lines.findIndex(line => isDiffLineAt(line, ref.side, ref.line))

/** The index of the anchor's first and last line among one hunk's lines, or `null` when it does not sit wholly in it. */
export const anchorSpanIn = (lines: ReadonlyArray<PatchLine>, anchor: ReviewAnchor): { readonly first: number; readonly last: number } | null => {
  const last = indexOfRef(lines, anchor.end)
  const first = anchor.start === null ? last : indexOfRef(lines, anchor.start)
  return first === -1 || last === -1 || first > last ? null : { first, last }
}

/** `anchor` stretched or shrunk to reach `ref`, or `null` when they are not in the same hunk: no comment spans two. */
export const anchorReaching = (lines: ReadonlyArray<PatchLine>, anchor: ReviewAnchor, ref: DiffLineRef): ReviewAnchor | null => {
  const span = anchorSpanIn(lines, anchor)
  const reached = indexOfRef(lines, ref)
  if (span === null || reached === -1) {
    return null
  }
  const start = anchor.start ?? anchor.end
  if (reached === span.first) {
    return { ...anchor, start: null, end: ref }
  }
  return reached < span.first ? { ...anchor, start: ref } : { ...anchor, start, end: ref }
}

const LinesWithNeighbours = Schema.Struct({
  /** The line just above in the same hunk, or `null` where the hunk starts. */
  before: Schema.NullOr(Schema.String),
  lines: Schema.Array(Schema.String),
  after: Schema.NullOr(Schema.String),
})

/** What the diff said where a comment was written. Drafts kept by the first version hold their last line alone, which vouches for nothing. */
export const QuotedLines = Schema.Union([LinesWithNeighbours, Schema.String])
export type QuotedLines = typeof QuotedLines.Type

/** The hunk that shows every line of `anchor`, with their place in it. */
export const anchorInHunks = (hunks: ReadonlyArray<PatchHunk>, anchor: ReviewAnchor) => {
  for (const { lines } of hunks) {
    const span = anchorSpanIn(lines, anchor)
    if (span !== null) {
      return { lines, ...span }
    }
  }
  return null
}

/** What a comment on `anchor` is written on, or `null` when these hunks do not show it. */
export const quotedLinesAt = (hunks: ReadonlyArray<PatchHunk>, anchor: ReviewAnchor): typeof LinesWithNeighbours.Type | null => {
  const found = anchorInHunks(hunks, anchor)
  if (found === null) {
    return null
  }
  const { lines, first, last } = found
  return {
    before: lines[first - 1]?.text ?? null,
    lines: lines.slice(first, last + 1).map(line => line.text),
    after: lines[last + 1]?.text ?? null,
  }
}

/** `placed`: its lines and those next to them are as they were; `changed`: one of them may not be; `missing`: the diff no longer shows its lines. */
export type DraftStanding = 'placed' | 'changed' | 'missing'

interface PlacedDraft {
  readonly anchor: ReviewAnchor
  readonly quote: QuotedLines
}

/** Where a comment written on `quote` stands among a file's hunks as they are now. */
export const draftStandingAmong = (hunks: ReadonlyArray<PatchHunk>, draft: PlacedDraft): DraftStanding => {
  const now = quotedLinesAt(hunks, draft.anchor)
  const { quote } = draft
  if (now === null) {
    return 'missing'
  }
  return typeof quote !== 'string' &&
    now.before === quote.before &&
    now.after === quote.after &&
    now.lines.length === quote.lines.length &&
    now.lines.every((line, index) => line === quote.lines[index])
    ? 'placed'
    : 'changed'
}

/** Where a comment written on `quote` stands in the diff as it is now. */
export const draftStandingIn = (files: ReadonlyArray<PullRequestFile>, draft: PlacedDraft): DraftStanding => {
  const patch = files.find(file => file.path === draft.anchor.path)?.patch ?? null
  return patch === null ? 'missing' : draftStandingAmong(parseUnifiedPatch(patch), draft)
}

const sidedLineLabel = (ref: DiffLineRef) => (ref.side === 'old' ? `removed ${ref.line}` : String(ref.line))

/** `line 12`, `removed line 3`, `lines 5 to 8`. */
export const anchorLabel = (anchor: Pick<ReviewAnchor, 'start' | 'end'>): string => {
  const { start, end } = anchor
  if (start === null) {
    return end.side === 'old' ? `removed line ${end.line}` : `line ${end.line}`
  }
  return start.side === end.side && end.side === 'old'
    ? `removed lines ${start.line} to ${end.line}`
    : `lines ${sidedLineLabel(start)} to ${sidedLineLabel(end)}`
}
