import { describe, expect, it } from '@effect/vitest'
import { makePullRequestFile } from '../testing/pull-request-fixtures.ts'
import { anchorLabel, anchorReaching, anchorSpanIn, diffLineRefOf, draftStandingIn, quotedLinesAt } from './diff-placement.ts'
import type { DiffLineRef, ReviewAnchor } from './pull-request-review.ts'
import { parseUnifiedPatch } from './unified-patch.ts'

const path = 'src/queue.ts'
const patch = [
  '@@ -1,3 +1,3 @@',
  ' const size = 1',
  '-const open = false',
  '+const open = true',
  ' export { open }',
  '@@ -40 +40 @@',
  '-let last',
  '+let end',
].join('\n')
const lines = parseUnifiedPatch(patch)[0]?.lines ?? []

const old = (line: number): DiffLineRef => ({ side: 'old', line })
const added = (line: number): DiffLineRef => ({ side: 'new', line })
const at = (end: DiffLineRef, start: DiffLineRef | null = null): ReviewAnchor => ({ path, start, end })

describe('diffLineRefOf', () => {
  it('puts a comment on a removed line on the old side, and on any other line on the new one', () => {
    expect(lines.map(diffLineRefOf)).toEqual([added(1), old(2), added(2), added(3)])
  })

  it('gives git’s own notes no place', () => {
    const [hunk] = parseUnifiedPatch('@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file')
    expect(hunk?.lines.map(diffLineRefOf)).toEqual([old(1), added(1), null])
  })
})

describe('anchorSpanIn', () => {
  it('finds the lines from the first to the last, across both sides', () => {
    expect(anchorSpanIn(lines, at(added(2), old(2)))).toEqual({ first: 1, last: 2 })
    expect(anchorSpanIn(lines, at(added(3)))).toEqual({ first: 3, last: 3 })
  })

  it('finds nothing when one end is in another hunk, or the ends are the wrong way round', () => {
    expect(anchorSpanIn(lines, at(added(40), added(1)))).toBeNull()
    expect(anchorSpanIn(lines, at(added(1), added(3)))).toBeNull()
  })
})

describe('anchorReaching', () => {
  it('stretches a comment down or up to a line, and shrinks it back to its first', () => {
    expect(anchorReaching(lines, at(added(1)), added(3))).toEqual(at(added(3), added(1)))
    expect(anchorReaching(lines, at(added(3)), old(2))).toEqual(at(added(3), old(2)))
    expect(anchorReaching(lines, at(added(3), added(1)), added(1))).toEqual(at(added(1)))
  })

  it('reaches no line of another hunk', () => {
    expect(anchorReaching(lines, at(added(1)), added(40))).toBeNull()
  })
})

describe('draftStandingIn', () => {
  const draft = { anchor: at(added(2)), quote: { before: 'const open = false', lines: ['const open = true'], after: 'export { open }' } }

  it('tells a comment whose line is as it was from one whose line changed or left the diff', () => {
    expect(draftStandingIn([makePullRequestFile({ path, patch })], draft)).toBe('placed')
    expect(draftStandingIn([makePullRequestFile({ path, patch: patch.replace('open = true', 'open = null') })], draft)).toBe('changed')
    expect(draftStandingIn([makePullRequestFile({ path, patch: '@@ -40 +40 @@\n-let last\n+let end' })], draft)).toBe('missing')
    expect(draftStandingIn([makePullRequestFile({ path, patch: null })], draft)).toBe('missing')
    expect(draftStandingIn([], draft)).toBe('missing')
  })

  it('marks a comment when any line it covers, or one next to them, reads differently', () => {
    const range = at(added(2), old(2))
    const quote = quotedLinesAt(parseUnifiedPatch(patch), range)
    expect(quote).toEqual({ before: 'const size = 1', lines: ['const open = false', 'const open = true'], after: 'export { open }' })
    const standing = (from: string, to: string) =>
      quote === null ? null : draftStandingIn([makePullRequestFile({ path, patch: patch.replace(from, to) })], { anchor: range, quote })
    expect(standing('', '')).toBe('placed')
    expect(standing('open = false', 'open = null')).toBe('changed')
    expect(standing('size = 1', 'size = 2')).toBe('changed')
    expect(standing('export { open }', 'export { size }')).toBe('changed')
  })

  it('vouches for no draft that kept its last line alone', () => {
    expect(draftStandingIn([makePullRequestFile({ path, patch })], { anchor: at(added(2)), quote: 'const open = true' })).toBe('changed')
  })
})

describe('anchorLabel', () => {
  it('names one line or several, and says which are removed', () => {
    expect([at(added(12)), at(old(3)), at(added(8), added(5)), at(old(8), old(5)), at(added(8), old(5))].map(anchorLabel)).toEqual([
      'line 12',
      'removed line 3',
      'lines 5 to 8',
      'removed lines 5 to 8',
      'lines removed 5 to 8',
    ])
  })
})
