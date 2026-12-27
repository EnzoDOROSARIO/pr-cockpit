import { describe, expect, it } from '@effect/vitest'
import type { PullRequestLabelCandidate } from '../../domain/pull-request-labels.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { activeLabelIndexOf, initialLabelsState, isCandidateSelected, LabelMessage, labelsAfter, visibleLabelCandidatesOf } from './labels-state.ts'

const target = makePullRequestTarget(7)
const other = makePullRequestTarget(8)
const candidates: ReadonlyArray<PullRequestLabelCandidate> = [
  { name: 'area/web', color: '0000ff', description: 'Café' },
  { name: 'bug', color: 'd73a4a', description: null },
  { name: 'good first issue', color: '00ff00', description: 'Ship it' },
]
const context = (labels: ReadonlyArray<{ readonly name: string; readonly color: string }> = []) => ({ pullRequest: target, labels })
const loaded = (labels = candidates, hasMore = false) => LabelMessage.LoadedLabelCandidates({ pullRequest: target, output: { _tag: 'Found', labels, hasMore } })

const opened = () => {
  const step = labelsAfter(initialLabelsState, LabelMessage.OpenedLabelPicker(), context())
  expect(step.readCandidates).toBe(true)
  return labelsAfter(step.state, loaded(), context())
}

describe('labels state', () => {
  it('searches names and descriptions ignoring accents and case, moves with arrows and toggles the active row with Enter', () => {
    const start = opened()
    expect(visibleLabelCandidatesOf(start.state).map(label => label.name)).toEqual(['area/web', 'bug', 'good first issue'])
    expect(activeLabelIndexOf(start.state)).toBe(0)

    const searched = labelsAfter(start.state, LabelMessage.TypedLabelSearch({ query: 'CAFE' }), context())
    expect(visibleLabelCandidatesOf(searched.state).map(label => label.name)).toEqual(['area/web'])
    const moved = labelsAfter(searched.state, LabelMessage.MovedLabelHighlight({ delta: 1 }), context())
    expect(activeLabelIndexOf(moved.state)).toBe(0)

    const all = labelsAfter(start.state, LabelMessage.MovedLabelHighlight({ delta: -1 }), context())
    expect(activeLabelIndexOf(all.state)).toBe(2)
    const toggled = labelsAfter(all.state, LabelMessage.ToggledActiveLabel(), context())
    expect(isCandidateSelected(toggled.state.draft, [], 'good first issue')).toBe(true)
    expect(toggled.change).toBeNull()
  })

  it('closes with additions and removals compared with the latest labels of the pull request', () => {
    let state = opened().state
    state = labelsAfter(state, LabelMessage.ToggledLabel({ label: candidates[2]! }), context([{ name: 'bug', color: 'd73a4a' }])).state
    state = labelsAfter(state, LabelMessage.ToggledLabel({ label: candidates[1]! }), context([{ name: 'bug', color: 'd73a4a' }])).state
    const closed = labelsAfter(state, LabelMessage.ClosedLabelPicker(), context([{ name: 'bug', color: 'd73a4a' }]))
    expect(closed.state.open).toBe(false)
    expect(closed.change).toEqual({ add: ['good first issue'], remove: ['bug'] })
    expect(labelsAfter(closed.state, LabelMessage.ClosedLabelPicker(), context([{ name: 'bug', color: 'd73a4a' }])).change).toBeNull()
  })

  it('sends nothing when the host changed meanwhile to the state the draft asked for', () => {
    let state = opened().state
    state = labelsAfter(state, LabelMessage.ToggledLabel({ label: candidates[1]! }), context([{ name: 'bug', color: 'd73a4a' }])).state
    const changedOnHost = labelsAfter(state, LabelMessage.ClosedLabelPicker(), context([]))
    expect(changedOnHost.change).toBeNull()

    let added = opened().state
    added = labelsAfter(added, LabelMessage.ToggledLabel({ label: candidates[2]! }), context([])).state
    expect(labelsAfter(added, LabelMessage.ClosedLabelPicker(), context([{ name: 'good first issue', color: '00ff00' }])).change).toBeNull()
  })

  it('records which labels the forge refused, clears the failure on success, and ignores answers for another pull request', () => {
    const start = opened().state
    const empty = labelsAfter(start, LabelMessage.ClosedLabelPicker(), context())
    expect(empty.change).toBeNull()
    const change = { add: ['bug'], remove: ['good first issue'] }

    const partly = labelsAfter(
      start,
      LabelMessage.SucceededChangeLabels({
        pullRequest: target,
        change,
        output: { _tag: 'PartlyChanged', refused: [{ name: 'bug', change: 'add', message: 'Nope' }] },
      }),
      context(),
    )
    expect(partly.state.failure).toEqual({ add: ['bug'], remove: [], detail: 'Nope' })

    const otherAnswer = labelsAfter(
      partly.state,
      LabelMessage.SucceededChangeLabels({
        pullRequest: other,
        change,
        output: { _tag: 'Done' },
      }),
      context(),
    )
    expect(otherAnswer.state.failure).toEqual(partly.state.failure)

    const blocked = labelsAfter(
      partly.state,
      LabelMessage.SucceededChangeLabels({
        pullRequest: target,
        change,
        output: { _tag: 'Blocked', message: 'Validation Failed' },
      }),
      context(),
    )
    expect(blocked.state.failure).toEqual({ add: ['bug'], remove: ['good first issue'], detail: 'Validation Failed' })

    const done = labelsAfter(blocked.state, LabelMessage.SucceededChangeLabels({ pullRequest: target, change, output: { _tag: 'Done' } }), context())
    expect(done.state.failure).toBeNull()
  })

  it('shows a read failure and drops stale drafts when another pull request opens', () => {
    const open = labelsAfter(initialLabelsState, LabelMessage.OpenedLabelPicker(), context())
    const failed = labelsAfter(open.state, LabelMessage.FailedReadLabelCandidates({ pullRequest: target, message: 'offline' }), context())
    expect(failed.state.read).toEqual({ _tag: 'Failed', message: 'offline' })
    expect(labelsAfter(failed.state, LabelMessage.OpenedLabelPicker(), context()).readCandidates).toBe(false)
    const noPullRequest = labelsAfter(
      open.state,
      LabelMessage.LoadedLabelCandidates({ pullRequest: target, output: { _tag: 'Found', labels: [], hasMore: false } }),
      {
        pullRequest: null,
        labels: [],
      },
    )
    expect(noPullRequest.state.read).toEqual({ _tag: 'Reading' })
  })
})
