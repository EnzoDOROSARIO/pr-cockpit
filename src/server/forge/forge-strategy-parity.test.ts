import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { ForgeAction } from '../../domain/forge-capabilities.ts'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import { PullRequestReviewWrite } from '../../domain/pull-request-review.ts'
import type { PullRequestState } from '../../domain/pull-request.ts'
import { makeInMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import {
  makePullRequestActivity,
  makePullRequestComment,
  makePullRequestDetail,
  makePullRequestTarget,
  makeReviewThread,
} from '../../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../../testing/replaying-github-port.ts'
import type { GraphqlReplay, RestReplay } from '../../testing/replaying-github-port.ts'
import { makeGitHubStrategy } from '../github/github-strategy.ts'
import { GitHubRequestFailed } from '../github/github-port.ts'
import type { ForgeStrategy } from './forge-strategy.ts'

const target = makePullRequestTarget(7)
const seenHead = 'df52a2691ec8df8e545c0762920b09795c74d3d2'
const pushedHead = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567'

/** Every action, as a person sends it. A new `PullRequestAction` case does not typecheck until it is listed here. */
const actions: Readonly<Record<PullRequestAction['_tag'], PullRequestAction>> = {
  ready: PullRequestAction.cases.ready.make({}),
  merge: PullRequestAction.cases.merge.make({ method: 'squash', expectedHeadSha: seenHead }),
}

/** What GitHub answers when it accepts each action's mutation, as `runMutation` reads it. */
const gitHubAccepts: Readonly<Record<PullRequestAction['_tag'], { readonly field: string; readonly data: unknown }>> = {
  ready: { field: 'markPullRequestReadyForReview', data: { pullRequest: { isDraft: false } } },
  merge: { field: 'mergePullRequest', data: { pullRequest: { state: 'MERGED' } } },
}

interface World {
  readonly state: Extract<PullRequestState, 'open' | 'closed' | 'merged'>
  readonly isDraft: boolean
  readonly headMoved: boolean
  readonly permitted: boolean
}

const worlds: ReadonlyArray<World> = (['open', 'closed', 'merged'] as const).flatMap(state =>
  [false, true].flatMap(isDraft => [false, true].flatMap(headMoved => [false, true].map(permitted => ({ state, isDraft, headMoved, permitted })))),
)

const ALL_ACTIONS: ReadonlyArray<ForgeAction> = ['merge', 'ready', 'close', 'reopen']

/** The pull request as GitHub's action target query answers it, then its answer to the mutation, then the read again. */
const gitHubReplays = (world: World, tag: PullRequestAction['_tag']): ReadonlyArray<GraphqlReplay> => {
  const pullRequest = {
    id: 'PR_kwDOAbCdEf5xYz12',
    state: world.state.toUpperCase(),
    isDraft: world.isDraft,
    headRefOid: world.headMoved ? pushedHead : seenHead,
  }
  const read: GraphqlReplay = { _tag: 'Answer', data: { repository: { pullRequest } } }
  const accepts = gitHubAccepts[tag]
  const mutation: GraphqlReplay = world.permitted
    ? { _tag: 'Answer', data: { [accepts.field]: accepts.data } }
    : { _tag: 'Answer', data: { [accepts.field]: null }, errors: [{ type: 'FORBIDDEN', message: 'ada may not do this' }] }
  return [read, mutation, read]
}

const settledTag = (strategy: ForgeStrategy, action: PullRequestAction) =>
  Effect.map(Effect.result(strategy.runAction(target, action)), settled => (settled._tag === 'Success' ? settled.success._tag : settled.failure._tag))

const gitHubAnswer = (world: World, tag: PullRequestAction['_tag']) =>
  Effect.gen(function* () {
    const replays = gitHubReplays(world, tag)
    let next = 0
    const replaying = makeReplayingGitHubPort({
      viewer: 'ada',
      answer: () => {
        const replay = replays[Math.min(next, replays.length - 1)]
        next += 1
        return replay ?? replays[0]!
      },
    })
    return yield* settledTag(yield* makeGitHubStrategy(replaying.port), actions[tag])
  })

const inMemoryAnswer = (world: World, tag: PullRequestAction['_tag']) => {
  const forge = makeInMemoryForgeStrategy({
    viewer: 'ada',
    capabilities: { actions: [...ALL_ACTIONS], mergeMethods: ['squash'] },
    details: [
      makePullRequestDetail({
        number: 7,
        state: world.state,
        isDraft: world.isDraft,
        headSha: world.headMoved ? pushedHead : seenHead,
        mergedAt: world.state === 'merged' ? '2026-12-13T10:00:00Z' : null,
        closedAt: world.state === 'open' ? null : '2026-12-13T10:00:00Z',
        merge: { status: 'clean', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions: world.permitted ? ALL_ACTIONS : [] },
      }),
    ],
  })
  return settledTag(forge.strategy, actions[tag])
}

const describeWorld = (world: World) =>
  `${world.isDraft ? 'draft ' : ''}${world.state}${world.headMoved ? ', head moved' : ''}, viewer ${world.permitted ? 'permitted' : 'forbidden'}`

/**
 * The in-memory forge stands in for GitHub in every service and view test, so it must answer an action as the GitHub
 * strategy does, in the same order of checks (head, state, then the viewer's permission), whatever the pull request.
 */
describe('the in-memory forge answers actions as the GitHub strategy does', () => {
  for (const { _tag: tag } of Object.values(actions)) {
    it.effect(`${tag}: same outcome in every state`, () =>
      Effect.gen(function* () {
        const mismatches: Array<string> = []
        for (const world of worlds) {
          const gitHub = yield* gitHubAnswer(world, tag)
          const inMemory = yield* inMemoryAnswer(world, tag)
          if (gitHub !== inMemory) {
            mismatches.push(`${describeWorld(world)}: GitHub ${gitHub}, in-memory ${inMemory}`)
          }
        }
        expect(mismatches).toEqual([])
      }),
    )
  }
})

const { cases } = PullRequestReviewWrite

/** Every review write. A new `PullRequestReviewWrite` case does not typecheck until it is listed here. */
const reviewWrites: Readonly<Record<PullRequestReviewWrite['_tag'], PullRequestReviewWrite>> = {
  Comment: cases.Comment.make({ body: 'Hello' }),
  Reply: cases.Reply.make({ threadId: 'thread-1', body: 'Fixed' }),
  EditComment: cases.EditComment.make({ commentId: 'comment-1', place: 'conversation', body: 'Better' }),
  SetThreadResolved: cases.SetThreadResolved.make({ threadId: 'thread-1', resolved: true }),
  SetReaction: cases.SetReaction.make({ subjectId: 'comment-1', content: 'heart', reacted: true }),
  SetReviewerRequested: cases.SetReviewerRequested.make({ reviewer: { login: 'grace', kind: 'person' }, requested: true }),
  SubmitReview: cases.SubmitReview.make({ verdict: 'approve', body: '', comments: [], expectedHeadSha: seenHead }),
}

interface ReviewWorld {
  readonly headMoved: boolean
  readonly viewerIsAuthor: boolean
  readonly locked: boolean
  readonly writer: boolean
  readonly subjectDeleted: boolean
}

const BOTH = [false, true] as const
const reviewWorlds: ReadonlyArray<ReviewWorld> = BOTH.flatMap(headMoved =>
  BOTH.flatMap(viewerIsAuthor =>
    BOTH.flatMap(locked => BOTH.flatMap(writer => BOTH.map(subjectDeleted => ({ headMoved, viewerIsAuthor, locked, writer, subjectDeleted })))),
  ),
)

const subjectWrites: ReadonlySet<PullRequestReviewWrite['_tag']> = new Set(['Reply', 'EditComment', 'SetThreadResolved', 'SetReaction'])

const settledReviewTag = (strategy: ForgeStrategy, write: PullRequestReviewWrite) =>
  Effect.map(Effect.result(strategy.runReviewWrite(target, write)), settled => (settled._tag === 'Success' ? settled.success._tag : settled.failure._tag))

const gitHubReviewAnswer = (world: ReviewWorld, tag: PullRequestReviewWrite['_tag']) =>
  Effect.gen(function* () {
    const id = 'PR_kwDOAbCdEf5xYz12'
    const pullRequest = { id, headRefOid: world.headMoved ? pushedHead : seenHead, locked: world.locked, viewerDidAuthor: world.viewerIsAuthor }
    const repository = { viewerPermission: world.writer ? 'WRITE' : 'READ', isArchived: false, pullRequest }
    const accepted = { any: true }
    const rest: RestReplay = subjectWrites.has(tag)
      ? { _tag: 'Failure', error: new GitHubRequestFailed({ host: target.host, status: 500, message: 'not over REST' }) }
      : { _tag: 'Answer', body: {} }
    const replaying = makeReplayingGitHubPort({
      viewer: 'ada',
      answer: ({ operationName }) =>
        operationName === 'PrCockpitReviewTarget' || operationName === 'PrCockpitReviewSubject'
          ? { _tag: 'Answer', data: { repository, node: world.subjectDeleted ? null : { ofComment: { id } } } }
          : {
              _tag: 'Answer',
              data: {
                addComment: accepted,
                addPullRequestReviewThreadReply: accepted,
                updateIssueComment: accepted,
                resolveReviewThread: accepted,
                addReaction: accepted,
                addPullRequestReview: accepted,
              },
            },
      answerRest: () => rest,
    })
    return yield* settledReviewTag(yield* makeGitHubStrategy(replaying.port), reviewWrites[tag])
  })

const inMemoryReviewAnswer = (world: ReviewWorld, tag: PullRequestReviewWrite['_tag']) => {
  const forge = makeInMemoryForgeStrategy({
    viewer: 'ada',
    details: [makePullRequestDetail({ number: 7, headSha: world.headMoved ? pushedHead : seenHead })],
    activities: [
      {
        pullRequest: target,
        activity: makePullRequestActivity({
          comments: world.subjectDeleted ? [] : [makePullRequestComment({ viewerCanEdit: true })],
          threads: world.subjectDeleted ? [] : [makeReviewThread()],
          permissions: {
            comment: !world.locked || world.writer,
            verdicts: world.viewerIsAuthor ? ['comment'] : ['comment', 'approve', 'request-changes'],
            requestReviewers: world.writer,
            approvalCounts: world.writer,
          },
        }),
      },
    ],
    reviewerCandidates: [{ login: 'grace', kind: 'person', name: null, avatarUrl: null, isRequested: false }],
  })
  return settledReviewTag(forge.strategy, reviewWrites[tag])
}

describe('the in-memory forge answers review writes as the GitHub strategy does', () => {
  for (const { _tag: tag } of Object.values(reviewWrites)) {
    it.effect(`${tag}: same outcome in every state`, () =>
      Effect.gen(function* () {
        const mismatches: Array<string> = []
        for (const world of reviewWorlds) {
          const gitHub = yield* gitHubReviewAnswer(world, tag)
          const inMemory = yield* inMemoryReviewAnswer(world, tag)
          if (gitHub !== inMemory) {
            mismatches.push(`${JSON.stringify(world)}: GitHub ${gitHub}, in-memory ${inMemory}`)
          }
        }
        expect(mismatches).toEqual([])
      }),
    )
  }
})
