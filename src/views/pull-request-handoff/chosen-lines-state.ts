import { Schema } from 'effect'
import { anchorInHunks, anchorLabel, anchorReaching, diffLineRefOf, isDiffLineAt } from '../../domain/diff-placement.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { ReviewAnchor, reviewAnchorKey } from '../../domain/pull-request-review.ts'
import type { DiffLineRef } from '../../domain/pull-request-review.ts'
import { commitsOfShownDiff } from '../../domain/shown-diff.ts'
import type { ShownDiff } from '../../domain/shown-diff.ts'
import { parsedHunksOf } from '../pull-request-detail/parsed-patch-hunks.ts'
import type { PatchHunk, PatchLine } from '../../domain/unified-patch.ts'
import type { PullRequestReviewState } from '../pull-request-review/pull-request-review-state.ts'
import { handoffThreadLabelOf } from './handoff-state.ts'
import type { HandoffButtonWords, HandoffSubject, HandoffTargets } from './handoff-state.ts'
import type { ChosenLinesMessage } from './chosen-lines-message.ts'

export const ChosenLinesSelection = Schema.Struct({
  anchor: ReviewAnchor,
  commit: Schema.String,
  wholePullRequest: Schema.Boolean,
})
export type ChosenLinesSelection = typeof ChosenLinesSelection.Type

export const ChosenLinesState = Schema.Struct({
  selection: Schema.NullOr(ChosenLinesSelection),
})
export type ChosenLinesState = typeof ChosenLinesState.Type

export const initialChosenLinesState: ChosenLinesState = { selection: null }

export type ChosenLinesDirection = 'above' | 'below'

export const chosenLineButtonKey = (path: string, ref: DiffLineRef): string => JSON.stringify([path, ref.side, ref.line])

export const chooseLineLabelOf = (anchor: Pick<ReviewAnchor, 'end'>): string => `Choose ${anchorLabel({ start: null, end: anchor.end })}`

export const chosenLinesLabelOf = (anchor: ReviewAnchor): string => {
  const label = anchorLabel(anchor)
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`
}

export const chosenLinesButtonWordsOf = (targets: HandoffTargets, one: boolean): HandoffButtonWords => {
  const line = one ? 'line' : 'lines'
  const thisLine = one ? 'this line' : 'these lines'
  switch (targets._tag) {
    case 'None':
      return {
        label: `Add ${line} to new thread`,
        tip: `Starts a thread on this pull request's branch and puts ${thisLine} in its message box as context, for you to ask your question`,
        hasPopup: false,
      }
    case 'One':
      return {
        label: `Add ${line} to thread`,
        tip: `Puts ${thisLine} in the message box of ${handoffThreadLabelOf(targets.thread.title, 'the linked thread')} as context, for you to ask your question`,
        hasPopup: false,
      }
    case 'Several':
      return {
        label: `Add ${line} to thread`,
        tip: `Choose which of the ${targets.threads.length} linked threads gets ${thisLine}`,
        hasPopup: true,
      }
    case 'Reading':
    case 'Unreadable':
      return {
        label: `Add ${line} to thread`,
        tip: `Reads the linked threads, then puts ${thisLine} in a message box`,
        hasPopup: false,
      }
  }
}

const startNewChoice = (commit: string, wholePullRequest: boolean, path: string, ref: DiffLineRef): ChosenLinesState => ({
  selection: { anchor: { path, start: null, end: ref }, commit, wholePullRequest },
})

export const pickChosenLine = (
  state: ChosenLinesState,
  options: {
    readonly commit: string
    readonly wholePullRequest: boolean
    readonly path: string
    readonly hunk: PatchHunk
    readonly ref: DiffLineRef
    readonly shift: boolean
  },
): ChosenLinesState => {
  const current = state.selection
  if (
    !options.shift ||
    current === null ||
    current.commit !== options.commit ||
    current.wholePullRequest !== options.wholePullRequest ||
    current.anchor.path !== options.path
  ) {
    return startNewChoice(options.commit, options.wholePullRequest, options.path, options.ref)
  }
  const stretched = anchorReaching(options.hunk.lines, current.anchor, options.ref)
  return stretched === null
    ? startNewChoice(options.commit, options.wholePullRequest, options.path, options.ref)
    : { selection: { anchor: stretched, commit: options.commit, wholePullRequest: options.wholePullRequest } }
}

export const neighbourAnchorOf = (hunk: PatchHunk, anchor: ReviewAnchor, direction: ChosenLinesDirection): ReviewAnchor | null => {
  const found = anchorInHunks([hunk], anchor)
  if (found === null) {
    return null
  }
  const step = direction === 'above' ? -1 : 1
  let index = direction === 'above' ? found.first - 1 : found.last + 1
  while (index >= 0 && index < hunk.lines.length) {
    const line = hunk.lines[index]
    const ref = line === undefined ? null : diffLineRefOf(line)
    if (ref !== null) {
      return anchorReaching(hunk.lines, anchor, ref)
    }
    index += step
  }
  return null
}

export const stretchChosenLines = (state: ChosenLinesState, hunk: PatchHunk, direction: ChosenLinesDirection): ChosenLinesState => {
  const selection = state.selection
  if (selection === null) {
    return state
  }
  const anchor = neighbourAnchorOf(hunk, selection.anchor, direction)
  return anchor === null ? state : { selection: { ...selection, anchor } }
}

export const clearChosenLines = (state: ChosenLinesState): ChosenLinesState => (state.selection === null ? state : initialChosenLinesState)

export const keptCommentAt = (review: Pick<PullRequestReviewState, 'drafts'>, anchor: ReviewAnchor): boolean => {
  const key = reviewAnchorKey(anchor)
  return review.drafts.comments.some(comment => reviewAnchorKey(comment.anchor) === key)
}

export const stretchedAnchorTaken = (review: Pick<PullRequestReviewState, 'drafts'>, to: ReviewAnchor): boolean => {
  const key = reviewAnchorKey(to)
  return (
    review.drafts.comments.some(comment => reviewAnchorKey(comment.anchor) === key) ||
    review.drafts.texts.some(entry => entry.field._tag === 'Line' && reviewAnchorKey(entry.field.anchor) === key)
  )
}

export const chosenLinesInFileOf = (
  file: Pick<PullRequestFile, 'path' | 'patch'>,
  anchor: ReviewAnchor,
): { readonly hunk: PatchHunk; readonly lines: ReadonlyArray<PatchLine> } | null => {
  if (file.path !== anchor.path || file.patch === null) {
    return null
  }
  for (const hunk of parsedHunksOf(file, file.patch)) {
    const found = anchorInHunks([hunk], anchor)
    if (found !== null) {
      return { hunk, lines: found.lines.slice(found.first, found.last + 1) }
    }
  }
  return null
}

export const chosenLinesInFilesOf = (
  files: ReadonlyArray<PullRequestFile>,
  anchor: ReviewAnchor,
): { readonly hunk: PatchHunk; readonly lines: ReadonlyArray<PatchLine> } | null => {
  const file = files.find(each => each.path === anchor.path)
  return file === undefined ? null : chosenLinesInFileOf(file, anchor)
}

export const shownCommitOf = (shownDiff: ShownDiff): string | null => commitsOfShownDiff(shownDiff).newSide

export const visibleChosenLinesOf = (state: ChosenLinesState, shownDiff: ShownDiff): ChosenLinesSelection | null => {
  const selection = state.selection
  const commit = shownCommitOf(shownDiff)
  const wholePullRequest = shownDiff._tag === 'AllChanges'
  return selection !== null && commit !== null && selection.commit === commit && selection.wholePullRequest === wholePullRequest ? selection : null
}

export const chosenLinesSubjectOf = (
  shownDiff: ShownDiff,
  anchor: ReviewAnchor,
  lines: ReadonlyArray<PatchLine>,
): Extract<HandoffSubject, { readonly _tag: 'Lines' }> | null => {
  const { newSide, oldSide } = commitsOfShownDiff(shownDiff)
  if (newSide === null) {
    return null
  }
  return {
    _tag: 'Lines',
    anchor,
    wholePullRequest: shownDiff._tag === 'AllChanges',
    newSide,
    oldSide,
    lines: lines.map(line => ({ ...line })),
  }
}

export type ChosenLinesFocus =
  | { readonly _tag: 'ChooseLine'; readonly path: string; readonly ref: DiffLineRef }
  | { readonly _tag: 'Action' }
  | { readonly _tag: 'Above' }
  | { readonly _tag: 'Below' }

export interface ChosenLinesTransition {
  readonly state: ChosenLinesState
  readonly focus: ChosenLinesFocus | null
}

export const chosenLinesTransition = (
  state: ChosenLinesState,
  message: ChosenLinesMessage,
  facts: { readonly shownDiff: ShownDiff; readonly files: ReadonlyArray<PullRequestFile> },
): ChosenLinesTransition => {
  const commit = shownCommitOf(facts.shownDiff)
  switch (message._tag) {
    case 'PickedLine': {
      if (commit === null) {
        return { state, focus: null }
      }
      const file = facts.files.find(each => each.path === message.path)
      if (file === undefined || file.patch === null) {
        return { state, focus: null }
      }
      const hunk = parsedHunksOf(file, file.patch).find(each => each.lines.some(line => isDiffLineAt(line, message.ref.side, message.ref.line)))
      if (hunk === undefined) {
        return { state, focus: null }
      }
      const wholePullRequest = facts.shownDiff._tag === 'AllChanges'
      const next = pickChosenLine(state, { commit, wholePullRequest, path: message.path, hunk, ref: message.ref, shift: message.shift })
      const changed =
        next.selection !== null &&
        (state.selection === null ||
          state.selection.commit !== next.selection.commit ||
          state.selection.wholePullRequest !== next.selection.wholePullRequest ||
          reviewAnchorKey(state.selection.anchor) !== reviewAnchorKey(next.selection.anchor))
      return {
        state: next,
        focus: changed ? { _tag: 'ChooseLine', path: message.path, ref: message.ref } : null,
      }
    }
    case 'LineAbove':
    case 'LineBelow': {
      const selection = visibleChosenLinesOf(state, facts.shownDiff)
      if (selection === null) {
        return { state, focus: null }
      }
      const file = facts.files.find(each => each.path === selection.anchor.path)
      const place = file === undefined ? null : chosenLinesInFileOf(file, selection.anchor)
      if (place === null) {
        return { state, focus: null }
      }
      const direction: ChosenLinesDirection = message._tag === 'LineAbove' ? 'above' : 'below'
      const next = stretchChosenLines(state, place.hunk, direction)
      if (next === state || next.selection === null) {
        return { state, focus: null }
      }
      return {
        state: next,
        focus:
          neighbourAnchorOf(place.hunk, next.selection.anchor, direction) === null ? { _tag: 'Action' } : { _tag: direction === 'above' ? 'Above' : 'Below' },
      }
    }
    case 'Cleared': {
      const selection = visibleChosenLinesOf(state, facts.shownDiff)
      if (selection === null) {
        return { state: clearChosenLines(state), focus: null }
      }
      return {
        state: clearChosenLines(state),
        focus: { _tag: 'ChooseLine', path: selection.anchor.path, ref: selection.anchor.end },
      }
    }
  }
}
