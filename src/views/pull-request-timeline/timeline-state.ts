import { Schema } from 'effect'
import type { PullRequestTimelineOutput } from '../../contracts/pull-request-timeline-contract.ts'
import { PullRequestTimeline } from '../../domain/pull-request-timeline.ts'

export const TimelineReadState = Schema.TaggedUnion({
  Unread: {},
  Reading: {
    previous: Schema.NullOr(PullRequestTimeline),
    collected: Schema.NullOr(PullRequestTimeline),
    pagesRead: Schema.Int,
  },
  Found: { timeline: PullRequestTimeline },
  Failed: { message: Schema.String, previous: Schema.NullOr(PullRequestTimeline) },
})
export type TimelineReadState = typeof TimelineReadState.Type

export const TimelineEarlierState = Schema.TaggedUnion({
  Idle: {},
  Reading: { before: Schema.String },
  Failed: { before: Schema.String, message: Schema.String },
})
export type TimelineEarlierState = typeof TimelineEarlierState.Type

export const PullRequestTimelineState = Schema.Struct({
  read: TimelineReadState,
  earlier: TimelineEarlierState,
  pages: Schema.Int,
})
export type PullRequestTimelineState = typeof PullRequestTimelineState.Type

export const initialTimelineState: PullRequestTimelineState = { read: { _tag: 'Unread' }, earlier: { _tag: 'Idle' }, pages: 0 }

export const latestTimelineOf = (state: PullRequestTimelineState): PullRequestTimeline | null => {
  switch (state.read._tag) {
    case 'Unread':
      return null
    case 'Reading':
      return state.read.previous
    case 'Found':
      return state.read.timeline
    case 'Failed':
      return state.read.previous
  }
}

export const timelineReadFailureOf = (state: PullRequestTimelineState): string | null => (state.read._tag === 'Failed' ? state.read.message : null)

const targetPagesOf = (state: PullRequestTimelineState): number => Math.max(1, state.pages)

export const nextTimelinePageRequest = (state: PullRequestTimelineState): { readonly before: string | null } | null => {
  if (state.read._tag !== 'Reading') {
    return null
  }
  if (state.read.collected === null) {
    return { before: null }
  }
  if (state.read.pagesRead >= targetPagesOf(state) || !state.read.collected.hasEarlier || state.read.collected.earlierCursor === null) {
    return null
  }
  return { before: state.read.collected.earlierCursor }
}

export const startTimelineRead = (state: PullRequestTimelineState, force = false): { readonly state: PullRequestTimelineState; readonly started: boolean } => {
  if (!force && (state.read._tag === 'Reading' || state.read._tag === 'Found')) {
    return { state, started: false }
  }
  const extraPage = state.read._tag === 'Found' && state.earlier._tag === 'Reading' ? 1 : 0
  return {
    state: {
      ...state,
      pages: state.pages + extraPage,
      read: { _tag: 'Reading', previous: latestTimelineOf(state), collected: null, pagesRead: 0 },
      earlier: state.earlier._tag === 'Reading' ? state.earlier : { _tag: 'Idle' },
    },
    started: true,
  }
}

export const startLoadEarlier = (state: PullRequestTimelineState): { readonly state: PullRequestTimelineState; readonly before: string } | null => {
  if (state.read._tag !== 'Found' || state.earlier._tag !== 'Idle') {
    return null
  }
  const { timeline } = state.read
  if (!timeline.hasEarlier || timeline.earlierCursor === null) {
    return null
  }
  return { state: { ...state, earlier: { _tag: 'Reading', before: timeline.earlierCursor } }, before: timeline.earlierCursor }
}

export const startLoadEarlierDuringRead = (state: PullRequestTimelineState): PullRequestTimelineState | null => {
  if (state.read._tag !== 'Reading' || state.earlier._tag !== 'Idle') {
    return null
  }
  const timeline = state.read.previous
  if (timeline === null || !timeline.hasEarlier || timeline.earlierCursor === null) {
    return null
  }
  return { ...state, earlier: { _tag: 'Reading', before: timeline.earlierCursor }, pages: state.pages + 1 }
}

export const startRetryEarlier = (state: PullRequestTimelineState): { readonly state: PullRequestTimelineState; readonly before: string } | null => {
  if (state.read._tag !== 'Found' || state.earlier._tag !== 'Failed') {
    return null
  }
  const { before } = state.earlier
  return { state: { ...state, earlier: { _tag: 'Reading', before } }, before }
}

const failureMessageOf = (output: Exclude<PullRequestTimelineOutput, { readonly _tag: 'Found' }>): string => {
  switch (output._tag) {
    case 'SignInRequired':
      return `${output.message} ${output.hint}`
    case 'NotFound':
    case 'UnsupportedHost':
    case 'ForgeRequestFailed':
      return output.message
  }
}

const mergedEarlier = (older: PullRequestTimeline, current: PullRequestTimeline): PullRequestTimeline => ({
  events: [...older.events, ...current.events],
  hasEarlier: older.hasEarlier,
  earlierCursor: older.earlierCursor,
})

export const receiveTimelinePage = (state: PullRequestTimelineState, before: string | null, output: PullRequestTimelineOutput): PullRequestTimelineState => {
  if (state.read._tag === 'Reading') {
    const expected = nextTimelinePageRequest(state)
    if (expected === null || expected.before !== before) {
      return state
    }
    if (output._tag !== 'Found') {
      return {
        ...state,
        read: { _tag: 'Failed', message: failureMessageOf(output), previous: state.read.previous },
        earlier: { _tag: 'Idle' },
      }
    }
    const current = state.read.collected
    const collected = before === null || current === null ? output.timeline : mergedEarlier(output.timeline, current)
    const pagesRead = state.read.pagesRead + 1
    if (pagesRead >= targetPagesOf(state) || !collected.hasEarlier || collected.earlierCursor === null) {
      return { ...state, read: { _tag: 'Found', timeline: collected }, earlier: { _tag: 'Idle' }, pages: pagesRead }
    }
    return { ...state, read: { _tag: 'Reading', previous: state.read.previous, collected, pagesRead } }
  }
  if (state.read._tag !== 'Found' || before === null || state.earlier._tag !== 'Reading' || state.earlier.before !== before) {
    return state
  }
  if (output._tag !== 'Found') {
    return { ...state, earlier: { _tag: 'Failed', before, message: failureMessageOf(output) } }
  }
  return {
    ...state,
    read: { _tag: 'Found', timeline: mergedEarlier(output.timeline, state.read.timeline) },
    earlier: { _tag: 'Idle' },
    pages: state.pages + 1,
  }
}

export const receiveTimelineFailure = (state: PullRequestTimelineState, before: string | null, message: string): PullRequestTimelineState => {
  if (state.read._tag === 'Reading') {
    const expected = nextTimelinePageRequest(state)
    if (expected === null || expected.before !== before) {
      return state
    }
    return {
      ...state,
      read: { _tag: 'Failed', message, previous: state.read.previous },
      earlier: { _tag: 'Idle' },
    }
  }
  if (state.read._tag !== 'Found' || before === null || state.earlier._tag !== 'Reading' || state.earlier.before !== before) {
    return state
  }
  return { ...state, earlier: { _tag: 'Failed', before, message } }
}
