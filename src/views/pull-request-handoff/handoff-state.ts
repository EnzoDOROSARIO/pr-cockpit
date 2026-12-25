import { Schema } from 'effect'
import type { PullRequestLinkedThreadsOutput } from '../../contracts/pull-request-linked-threads-contract.ts'
import { ReviewAnchor, reviewAnchorKey } from '../../domain/pull-request-review.ts'
import { LinkedThread } from '../../domain/thread-pull-request-link.ts'
import { PatchLine } from '../../domain/unified-patch.ts'
import type { PullRequestLinkedThreadsUnreadable } from '../queries/list-pull-request-linked-threads.ts'
import type { RemoteAnswer } from '../queries/remote-answer.ts'

export const HandoffSubject = Schema.TaggedUnion({
  Finding: { subjectId: Schema.String },
  Discussion: { subjectId: Schema.String },
  OpenRemarks: {},
  Lines: {
    anchor: ReviewAnchor,
    wholePullRequest: Schema.Boolean,
    newSide: Schema.String,
    oldSide: Schema.NullOr(Schema.String),
    lines: Schema.Array(PatchLine),
  },
})
export type HandoffSubject = typeof HandoffSubject.Type

export const handoffSubjectKey = (subject: HandoffSubject): string => {
  switch (subject._tag) {
    case 'Finding':
      return `finding:${subject.subjectId}`
    case 'Discussion':
      return `discussion:${subject.subjectId}`
    case 'OpenRemarks':
      return 'open-remarks'
    case 'Lines':
      return `lines:${subject.wholePullRequest ? 'whole' : 'commit'}:${subject.newSide}:${reviewAnchorKey(subject.anchor)}`
  }
}

export const sameHandoffSubject = (left: HandoffSubject, right: HandoffSubject): boolean => handoffSubjectKey(left) === handoffSubjectKey(right)

export const HandoffPress = Schema.TaggedUnion({
  NewThread: {},
  Thread: {},
  Chosen: { threadId: Schema.String, title: Schema.String },
})
export type HandoffPress = typeof HandoffPress.Type

export type HandoffLinkedTargets =
  | { readonly _tag: 'None' }
  | { readonly _tag: 'One'; readonly thread: LinkedThread }
  | { readonly _tag: 'Several'; readonly threads: ReadonlyArray<LinkedThread> }

export type HandoffTargets = HandoffLinkedTargets | { readonly _tag: 'Reading' } | { readonly _tag: 'Unreadable' }

const newestLinkedFirst = (threads: ReadonlyArray<LinkedThread>): ReadonlyArray<LinkedThread> =>
  threads.length < 2 ? threads : [...threads].sort((left, right) => right.linkedAt.epochMilliseconds - left.linkedAt.epochMilliseconds)

export const handoffTargetsOfThreads = (threads: ReadonlyArray<LinkedThread>): HandoffLinkedTargets => {
  const ordered = newestLinkedFirst(threads)
  const [first, second] = ordered
  if (first === undefined) {
    return { _tag: 'None' }
  }
  return second === undefined ? { _tag: 'One', thread: first } : { _tag: 'Several', threads: ordered }
}

export const handoffTargetsOf = (answer: RemoteAnswer<PullRequestLinkedThreadsOutput, PullRequestLinkedThreadsUnreadable>): HandoffTargets => {
  switch (answer._tag) {
    case 'Initial':
      return { _tag: 'Reading' }
    case 'Success':
      return handoffTargetsOfThreads(answer.value.threads)
    case 'Failure':
      return { _tag: 'Unreadable' }
  }
}

export interface HandoffButtonWords {
  readonly label: string
  readonly tip: string
  readonly hasPopup: boolean
}

export const handoffButtonWordsOf = (targets: HandoffTargets): HandoffButtonWords => {
  switch (targets._tag) {
    case 'None':
      return {
        label: 'Fix in new thread',
        tip: "Starts a thread on this pull request's branch and puts the prompt in its message box, for you to review and send",
        hasPopup: false,
      }
    case 'One':
      return {
        label: 'Fix in thread',
        tip: `Puts a prompt in the message box of ${handoffThreadLabelOf(targets.thread.title, 'the linked thread')}, for you to review and send`,
        hasPopup: false,
      }
    case 'Several':
      return {
        label: 'Fix in thread',
        tip: `Choose which of the ${targets.threads.length} linked threads gets the prompt`,
        hasPopup: true,
      }
    case 'Reading':
    case 'Unreadable':
      return {
        label: 'Fix in thread',
        tip: 'Reads the linked threads, then puts the prompt in a message box',
        hasPopup: false,
      }
  }
}

export const discussionButtonWordsOf = (targets: HandoffTargets): HandoffButtonWords => {
  switch (targets._tag) {
    case 'None':
      return {
        label: 'Add to new thread',
        tip: "Starts a thread on this pull request's branch and puts this discussion in its message box as context, for you to ask your question",
        hasPopup: false,
      }
    case 'One':
      return {
        label: 'Add to thread',
        tip: `Puts this discussion in the message box of ${handoffThreadLabelOf(targets.thread.title, 'the linked thread')} as context, for you to ask your question`,
        hasPopup: false,
      }
    case 'Several':
      return {
        label: 'Add to thread',
        tip: `Choose which of the ${targets.threads.length} linked threads gets this discussion`,
        hasPopup: true,
      }
    case 'Reading':
    case 'Unreadable':
      return {
        label: 'Add to thread',
        tip: 'Reads the linked threads, then puts this discussion in a message box',
        hasPopup: false,
      }
  }
}

export const fixAllButtonWordsOf = (targets: HandoffTargets, openRemarks: number, missing: boolean): HandoffButtonWords => {
  const remarks = `${openRemarks} open ${openRemarks === 1 ? 'remark' : 'remarks'}`
  const label = `Fix ${remarks} in ${targets._tag === 'None' ? 'new thread' : 'thread'}`
  const baseTip = (() => {
    switch (targets._tag) {
      case 'None':
        return `Starts a thread on this pull request's branch and puts the ${remarks} in its message box, for you to review and send`
      case 'One':
        return `Puts the ${remarks} in the message box of ${handoffThreadLabelOf(targets.thread.title, 'the linked thread')}, for you to review and send`
      case 'Several':
        return `Choose which of the ${targets.threads.length} linked threads gets the ${remarks}`
      case 'Reading':
      case 'Unreadable':
        return `Reads the linked threads, then puts the ${remarks} in a message box`
    }
  })()
  return {
    label,
    tip: missing ? `${baseTip}. Some remarks were not read from the forge; the message says so.` : baseTip,
    hasPopup: targets._tag === 'Several',
  }
}

export const handoffPressedOf = (targets: HandoffTargets): HandoffPress => (targets._tag === 'None' ? { _tag: 'NewThread' } : { _tag: 'Thread' })

export const handoffThreadLabelOf = (title: string | null, untitled: string, quoted = true): string => {
  const trimmed = title?.trim() ?? ''
  if (trimmed === '') {
    return untitled
  }
  return quoted ? `“${trimmed}”` : trimmed
}

export const chosenThreadGoneMessageOf = (title: string): string =>
  `${handoffThreadLabelOf(title, 'The chosen thread')} is no longer linked to this pull request, so nothing was added. Press the button again.`

export interface HandoffNoteFacts {
  readonly subject: HandoffSubject
  readonly threadTitle: string | null
  readonly unread: boolean
  readonly cut: boolean
  readonly remarks?: number
}

const CUT_NOTE = ' It was too long to hold everything: it says what is missing.'

export const handoffNoteTextOf = (facts: HandoffNoteFacts): string => {
  const thread = handoffThreadLabelOf(facts.threadTitle, 'the thread')
  const ending = `${facts.unread ? ' It says that later comments of this thread are not in it.' : ''}${facts.cut ? CUT_NOTE : ''}`
  switch (facts.subject._tag) {
    case 'Finding':
      return `The prompt was added to the message box of ${thread}: review it there, then send it.${ending}`
    case 'Discussion':
      return `The discussion was added to the message box of ${thread}: write your question there, then send it.${ending}`
    case 'OpenRemarks': {
      const count = facts.remarks ?? 0
      const added = facts.cut
        ? `The open remarks were added to the message box of ${thread}: review them there, then send.`
        : count === 1
          ? `1 open remark was added to the message box of ${thread}: review it there, then send.`
          : `${count} open remarks were added to the message box of ${thread}: review them there, then send.`
      return `${added}${facts.unread ? ' It says what was not read from the forge.' : ''}${facts.cut ? CUT_NOTE : ''}`
    }
    case 'Lines': {
      const added = facts.subject.anchor.start === null ? 'The line was added' : 'The lines were added'
      return `${added} to the message box of ${thread}: write your question there, then send it.${facts.cut ? CUT_NOTE : ''}`
    }
  }
}

export const HandoffRunning = Schema.TaggedUnion({
  Reading: { subject: HandoffSubject, pressed: HandoffPress },
  Starting: {
    subject: HandoffSubject,
    prompt: Schema.String,
    unread: Schema.Boolean,
    cut: Schema.Boolean,
    remarks: Schema.optionalKey(Schema.Int),
  },
})
export type HandoffRunning = typeof HandoffRunning.Type

export const HandoffProblemKind = Schema.TaggedUnion({
  LinksUnread: {},
  NoThreadLinked: {},
  StartFailed: {},
  ChosenGone: { threadId: Schema.String },
  OtherDialogOpen: {},
  NoOpenRemark: {},
})
export type HandoffProblemKind = typeof HandoffProblemKind.Type

export const HandoffProblem = Schema.Struct({
  subject: HandoffSubject,
  kind: HandoffProblemKind,
  message: Schema.String,
})
export type HandoffProblem = typeof HandoffProblem.Type

export const handoffProblemAfterLinksRead = (problem: HandoffProblem | null, targets: HandoffLinkedTargets): HandoffProblem | null => {
  if (problem === null) {
    return null
  }
  switch (problem.kind._tag) {
    case 'LinksUnread':
      return null
    case 'NoThreadLinked':
      return targets._tag === 'None' ? problem : null
    case 'ChosenGone': {
      const threadId = problem.kind.threadId
      const linked =
        targets._tag === 'One'
          ? targets.thread.threadId === threadId
          : targets._tag === 'Several' && targets.threads.some(thread => thread.threadId === threadId)
      return linked ? null : problem
    }
    case 'StartFailed':
    case 'OtherDialogOpen':
    case 'NoOpenRemark':
      return problem
  }
}

export const HandoffChooser = Schema.Struct({
  subject: HandoffSubject,
  threads: Schema.Array(LinkedThread),
})
export type HandoffChooser = typeof HandoffChooser.Type

export const PullRequestHandoffState = Schema.Struct({
  running: Schema.NullOr(HandoffRunning),
  problem: Schema.NullOr(HandoffProblem),
  chooser: Schema.NullOr(HandoffChooser),
})
export type PullRequestHandoffState = typeof PullRequestHandoffState.Type

export const idleHandoffState: PullRequestHandoffState = { running: null, problem: null, chooser: null }

export interface HandoffView {
  readonly targets: HandoffTargets
  readonly running: HandoffRunning | null
  readonly problem: HandoffProblem | null
  readonly chooser: HandoffChooser | null
  readonly threadStarting: boolean
}

export const handoffViewOf = (state: PullRequestHandoffState, targets: HandoffTargets, threadStarting: boolean): HandoffView => ({
  targets,
  running: state.running,
  problem: state.problem,
  chooser: state.chooser,
  threadStarting,
})

export const handoffButtonBusyOf = (view: HandoffView, subject: HandoffSubject): boolean =>
  view.running !== null && sameHandoffSubject(view.running.subject, subject)

export const handoffButtonBlockedBy = (view: HandoffView): boolean => view.running !== null || view.threadStarting

export const handoffProblemOf = (view: HandoffView, subject: HandoffSubject): HandoffProblem | null =>
  view.problem !== null && sameHandoffSubject(view.problem.subject, subject) ? view.problem : null

export const handoffProblemMessageOf = (view: HandoffView, subject: HandoffSubject): string | null => handoffProblemOf(view, subject)?.message ?? null
