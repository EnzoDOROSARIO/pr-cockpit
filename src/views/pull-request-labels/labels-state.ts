import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { ChangeLabelsOutput, LabelCandidatesOutput } from '../../contracts/pull-request-label-contracts.ts'
import {
  isSelected,
  matchingPullRequestLabels,
  PullRequestLabelCandidate,
  PullRequestLabelsChange,
  selectionChanges,
  toggleSelection,
} from '../../domain/pull-request-labels.ts'
import type { LabelChangeRefusal, SelectionDraft } from '../../domain/pull-request-labels.ts'
import { samePullRequestTarget, PullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestLabel } from '../../domain/pull-request.ts'

export const LabelCandidatesRead = Schema.TaggedUnion({
  Unread: {},
  Reading: {},
  Found: { labels: Schema.Array(PullRequestLabelCandidate), hasMore: Schema.Boolean },
  Failed: { message: Schema.String },
})
export type LabelCandidatesRead = typeof LabelCandidatesRead.Type

export const LabelSelectionEntry = Schema.Struct({
  label: PullRequestLabelCandidate,
  selected: Schema.Boolean,
})
export type LabelSelectionEntry = typeof LabelSelectionEntry.Type

export const LabelFailure = Schema.Struct({
  add: Schema.Array(Schema.String),
  remove: Schema.Array(Schema.String),
  detail: Schema.NullOr(Schema.String),
})
export type LabelFailure = typeof LabelFailure.Type

export const PullRequestLabelsState = Schema.Struct({
  open: Schema.Boolean,
  query: Schema.String,
  active: Schema.Int,
  read: LabelCandidatesRead,
  draft: Schema.Array(LabelSelectionEntry),
  failure: Schema.NullOr(LabelFailure),
})
export type PullRequestLabelsState = typeof PullRequestLabelsState.Type

export const initialLabelsState: PullRequestLabelsState = {
  open: false,
  query: '',
  active: 0,
  read: { _tag: 'Unread' },
  draft: [],
  failure: null,
}

export const LabelMessage = UiSchema.TaggedEnum({
  OpenedLabelPicker: {},
  ClosedLabelPicker: {},
  TypedLabelSearch: { query: Schema.String },
  MovedLabelHighlight: { delta: Schema.Int },
  ToggledLabel: { label: PullRequestLabelCandidate },
  ToggledActiveLabel: {},
  LoadedLabelCandidates: { pullRequest: PullRequestTarget, output: LabelCandidatesOutput },
  FailedReadLabelCandidates: { pullRequest: PullRequestTarget, message: Schema.String },
  SucceededChangeLabels: { pullRequest: PullRequestTarget, change: PullRequestLabelsChange, output: ChangeLabelsOutput },
  FailedChangeLabels: { pullRequest: PullRequestTarget, change: PullRequestLabelsChange, message: Schema.String },
})
export type LabelMessage = typeof LabelMessage.Type

type LabelReadFailure =
  | { readonly _tag: 'SignInRequired'; readonly message: string; readonly hint: string }
  | { readonly _tag: 'NotFound' | 'UnsupportedHost'; readonly message: string }
  | { readonly _tag: 'ForgeRequestFailed'; readonly forgeName: string; readonly message: string }

const failureDetailOf = (failure: LabelReadFailure): string => {
  switch (failure._tag) {
    case 'SignInRequired':
      return `${failure.message} ${failure.hint}`
    case 'NotFound':
    case 'UnsupportedHost':
      return failure.message
    case 'ForgeRequestFailed':
      return `${failure.forgeName} could not be read: ${failure.message}`
  }
}

export const selectionDraftOf = (draft: ReadonlyArray<LabelSelectionEntry>): SelectionDraft<PullRequestLabelCandidate> =>
  new Map(draft.map(entry => [entry.label.name, { item: entry.label, selected: entry.selected }]))

const draftEntriesOf = (draft: SelectionDraft<PullRequestLabelCandidate>): ReadonlyArray<LabelSelectionEntry> =>
  [...draft.entries()].map(([, { item, selected }]) => ({ label: item, selected }))

export const candidateLabelsOf = (state: PullRequestLabelsState): ReadonlyArray<PullRequestLabelCandidate> =>
  state.read._tag === 'Found' ? state.read.labels : []

export const visibleLabelCandidatesOf = (state: PullRequestLabelsState): ReadonlyArray<PullRequestLabelCandidate> =>
  matchingPullRequestLabels(candidateLabelsOf(state), state.query)

export const activeLabelIndexOf = (state: PullRequestLabelsState): number => {
  const visible = visibleLabelCandidatesOf(state)
  if (visible.length === 0) {
    return -1
  }
  return Math.max(0, Math.min(visible.length - 1, state.active))
}

export const isCandidateSelected = (draft: ReadonlyArray<LabelSelectionEntry>, hostLabels: ReadonlyArray<PullRequestLabel>, name: string): boolean => {
  const entry = draft.find(candidate => candidate.label.name === name)
  return entry === undefined ? hostLabels.some(label => label.name === name) : entry.selected
}

export interface LabelsContext {
  readonly pullRequest: PullRequestTarget | null
  readonly labels: ReadonlyArray<PullRequestLabel>
}

export interface LabelsStep {
  readonly state: PullRequestLabelsState
  readonly readCandidates: boolean
  readonly change: PullRequestLabelsChange | null
}

const unchanged = (state: PullRequestLabelsState): LabelsStep => ({ state, readCandidates: false, change: null })

const refusedNamesOf = (refused: ReadonlyArray<LabelChangeRefusal>, change: LabelChangeRefusal['change']): ReadonlyArray<string> => [
  ...new Set(refused.flatMap(entry => (entry.change === change ? [entry.name] : []))),
]

const failureFromRefused = (refused: ReadonlyArray<LabelChangeRefusal>): LabelFailure | null => {
  if (refused.length === 0) {
    return null
  }
  const messages = [...new Set(refused.flatMap(entry => (entry.message === '' ? [] : [entry.message])))]
  return {
    add: refusedNamesOf(refused, 'add'),
    remove: refusedNamesOf(refused, 'remove'),
    detail: messages.length === 0 ? null : messages.join(' '),
  }
}

const failureFromOutput = (change: PullRequestLabelsChange, output: ChangeLabelsOutput): LabelFailure | null => {
  switch (output._tag) {
    case 'Done':
      return null
    case 'PartlyChanged':
      return failureFromRefused(output.refused)
    case 'NotPermitted':
    case 'Blocked':
      return { add: change.add, remove: change.remove, detail: output.message }
    case 'SignInRequired':
    case 'NotFound':
    case 'UnsupportedHost':
    case 'ForgeRequestFailed':
      return { add: change.add, remove: change.remove, detail: failureDetailOf(output) }
  }
}

export const labelsAfter = (state: PullRequestLabelsState, message: LabelMessage, context: LabelsContext): LabelsStep => {
  const concernsTarget = (target: PullRequestTarget): boolean => context.pullRequest !== null && samePullRequestTarget(target, context.pullRequest)
  switch (message._tag) {
    case 'OpenedLabelPicker': {
      if (state.open) {
        return unchanged(state)
      }
      return {
        state: { ...initialLabelsState, open: true, read: { _tag: 'Reading' } },
        readCandidates: true,
        change: null,
      }
    }
    case 'ClosedLabelPicker': {
      if (!state.open) {
        return unchanged(state)
      }
      const hostNames = new Set(context.labels.map(label => label.name))
      const { add, remove } = selectionChanges(selectionDraftOf(state.draft), name => hostNames.has(name))
      const change: PullRequestLabelsChange = { add: add.map(label => label.name), remove: remove.map(label => label.name) }
      return {
        state: { ...state, open: false, query: '', active: 0, draft: [] },
        readCandidates: false,
        change: change.add.length + change.remove.length === 0 ? null : change,
      }
    }
    case 'TypedLabelSearch':
      return state.open ? { ...unchanged(state), state: { ...state, query: message.query, active: 0 } } : unchanged(state)
    case 'MovedLabelHighlight': {
      if (!state.open) {
        return unchanged(state)
      }
      const visible = visibleLabelCandidatesOf(state)
      if (visible.length === 0) {
        return unchanged(state)
      }
      const current = Math.max(0, Math.min(visible.length - 1, state.active))
      const active = (current + message.delta + visible.length) % visible.length
      return { ...unchanged(state), state: { ...state, active } }
    }
    case 'ToggledLabel': {
      if (!state.open) {
        return unchanged(state)
      }
      const hostSelected = context.labels.some(label => label.name === message.label.name)
      const draft = toggleSelection(selectionDraftOf(state.draft), message.label.name, message.label, hostSelected)
      return { ...unchanged(state), state: { ...state, draft: draftEntriesOf(draft) } }
    }
    case 'ToggledActiveLabel': {
      if (!state.open) {
        return unchanged(state)
      }
      const visible = visibleLabelCandidatesOf(state)
      const index = activeLabelIndexOf(state)
      const label = index === -1 ? undefined : visible[index]
      if (label === undefined) {
        return unchanged(state)
      }
      const hostSelected = context.labels.some(entry => entry.name === label.name)
      const draft = toggleSelection(selectionDraftOf(state.draft), label.name, label, hostSelected)
      return { ...unchanged(state), state: { ...state, draft: draftEntriesOf(draft) } }
    }
    case 'LoadedLabelCandidates': {
      if (!concernsTarget(message.pullRequest)) {
        return unchanged(state)
      }
      const read: LabelCandidatesRead =
        message.output._tag === 'Found'
          ? { _tag: 'Found', labels: message.output.labels, hasMore: message.output.hasMore }
          : { _tag: 'Failed', message: failureDetailOf(message.output) }
      return { ...unchanged(state), state: { ...state, read, active: 0 } }
    }
    case 'FailedReadLabelCandidates': {
      if (!concernsTarget(message.pullRequest)) {
        return unchanged(state)
      }
      return { ...unchanged(state), state: { ...state, read: { _tag: 'Failed', message: message.message } } }
    }
    case 'SucceededChangeLabels': {
      if (!concernsTarget(message.pullRequest)) {
        return unchanged(state)
      }
      return { ...unchanged(state), state: { ...state, failure: failureFromOutput(message.change, message.output) } }
    }
    case 'FailedChangeLabels': {
      if (!concernsTarget(message.pullRequest)) {
        return unchanged(state)
      }
      return {
        ...unchanged(state),
        state: {
          ...state,
          failure: { add: message.change.add, remove: message.change.remove, detail: message.message },
        },
      }
    }
  }
}

export { isSelected }
