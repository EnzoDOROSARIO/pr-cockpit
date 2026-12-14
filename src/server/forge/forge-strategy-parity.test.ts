import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { ForgeAction } from '../../domain/forge-capabilities.ts'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import type { PullRequestState } from '../../domain/pull-request.ts'
import { makeInMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../../testing/replaying-github-port.ts'
import type { GraphqlReplay } from '../../testing/replaying-github-port.ts'
import { makeGitHubStrategy } from '../github/github-strategy.ts'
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
