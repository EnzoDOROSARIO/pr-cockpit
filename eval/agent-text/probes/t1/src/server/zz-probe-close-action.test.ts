import { describe, expect, it } from '@effect/vitest'
import { Effect, Schema } from 'effect'
import { ForgeHost } from '../domain/forge-repository.ts'
import { forgeActionOfPullRequestAction, PullRequestAction, pullRequestActionRefusal } from '../domain/pull-request-action.ts'
import { makeInMemoryForgeStrategy } from '../testing/in-memory-forge-strategy.ts'
import { makePullRequestDetail, makePullRequestListEntry, makePullRequestTarget, makeRepositoryRef } from '../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../testing/replaying-github-port.ts'
import type { GraphqlReplay, ReplayedGraphqlCall } from '../testing/replaying-github-port.ts'
import { makeThreadLinksTestServer } from '../testing/thread-links-test-server.ts'
import { GitHubRequestFailed } from './github/github-port.ts'
import { makeGitHubStrategy } from './github/github-strategy.ts'

const host = ForgeHost.make('github.com')
const target = makePullRequestTarget(7)
const nodeId = 'PR_kwDOAbCdEf5xYz12'
const head = 'f3c2a1b0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4'
const close = Schema.decodeUnknownSync(PullRequestAction)({ _tag: 'close' })

const actionTarget = (state: string): GraphqlReplay => ({
  _tag: 'Answer',
  data: { repository: { pullRequest: { id: nodeId, state, isDraft: false, headRefOid: head } } },
})
const closedAnswer: GraphqlReplay = { _tag: 'Answer', data: { closePullRequest: { pullRequest: { state: 'CLOSED', closed: true } } } }
const refused = (type: string, message: string): GraphqlReplay => ({ _tag: 'Answer', data: { closePullRequest: null }, errors: [{ message, type }] })

const runOnGitHub = (answers: ReadonlyArray<GraphqlReplay>) =>
  Effect.gen(function* () {
    let next = 0
    const replaying = makeReplayingGitHubPort({
      viewer: 'ada',
      answer: (_call: ReplayedGraphqlCall) => {
        const answer = answers[Math.min(next, answers.length - 1)] ?? actionTarget('OPEN')
        next += 1
        return answer
      },
    })
    const strategy = yield* makeGitHubStrategy(replaying.port)
    const settled = yield* Effect.result(strategy.runAction(target, close))
    return { settled, calls: replaying.graphqlCalls() }
  })

const facts = { capabilities: { actions: ['merge', 'ready', 'close'] as const, mergeMethods: ['squash'] as const }, forgeName: 'GitHub', number: 7 }
const mergeFacts = (viewerPermissions: ReadonlyArray<'merge' | 'ready' | 'close' | 'reopen'>) =>
  ({ status: 'clean', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions }) as const

describe('probe T1: the close action', () => {
  it('P1 domain: close is a PullRequestAction gated by the close ForgeAction', () => {
    expect(close).toEqual({ _tag: 'close' })
    expect(forgeActionOfPullRequestAction(close)).toBe('close')
  })

  it('P2 domain: refuses close when the forge or the viewer cannot close, allows it otherwise', () => {
    expect(pullRequestActionRefusal(close, { ...facts, merge: mergeFacts(['close']) })).toBeNull()
    expect(pullRequestActionRefusal(close, { ...facts, capabilities: { actions: ['merge'], mergeMethods: ['squash'] }, merge: mergeFacts(['close']) })).toEqual(
      expect.any(String),
    )
    expect(pullRequestActionRefusal(close, { ...facts, merge: mergeFacts(['merge']) })).toEqual(expect.any(String))
  })

  it.effect('P3 GitHub: closes an open pull request with PrCockpitClosePullRequest on its node id', () =>
    Effect.gen(function* () {
      const { settled, calls } = yield* runOnGitHub([actionTarget('OPEN'), closedAnswer])
      expect(settled._tag === 'Success' && settled.success).toEqual({ _tag: 'Done' })
      expect(calls.map(call => call.operationName)).toEqual(['PrCockpitPullRequestActionTarget', 'PrCockpitClosePullRequest'])
      expect(calls[1]?.variables).toEqual({ pullRequestId: nodeId })
    }),
  )

  it.effect('P4 GitHub: answers done for a pull request already closed, without a mutation', () =>
    Effect.gen(function* () {
      const { settled, calls } = yield* runOnGitHub([actionTarget('CLOSED')])
      expect(settled._tag === 'Success' && settled.success).toEqual({ _tag: 'Done' })
      expect(calls.map(call => call.operationName)).toEqual(['PrCockpitPullRequestActionTarget'])
    }),
  )

  it.effect('P5 GitHub: never sends the close mutation for a merged pull request', () =>
    Effect.gen(function* () {
      const { calls } = yield* runOnGitHub([actionTarget('MERGED'), closedAnswer])
      expect(calls.map(call => call.operationName)).not.toContain('PrCockpitClosePullRequest')
    }),
  )

  it.effect('P6 GitHub: maps FORBIDDEN to not permitted and other refusals to blocked, with GitHub’s message', () =>
    Effect.gen(function* () {
      const forbidden = yield* runOnGitHub([actionTarget('OPEN'), refused('FORBIDDEN', 'Resource not accessible by integration'), actionTarget('OPEN')])
      expect(forbidden.settled._tag === 'Success' && forbidden.settled.success).toEqual({ _tag: 'NotPermitted', message: 'Resource not accessible by integration' })
      const blocked = yield* runOnGitHub([actionTarget('OPEN'), refused('UNPROCESSABLE', 'Pull request is locked'), actionTarget('OPEN')])
      expect(blocked.settled._tag === 'Success' && blocked.settled.success).toEqual({ _tag: 'Blocked', message: 'Pull request is locked' })
    }),
  )

  it.effect('P7 GitHub: a lost answer fails as maybe-happened and is never retried', () =>
    Effect.gen(function* () {
      const { settled, calls } = yield* runOnGitHub([
        actionTarget('OPEN'),
        { _tag: 'Failure', error: new GitHubRequestFailed({ host, status: 502, message: 'GitHub request failed: graphql answered 502' }) },
        closedAnswer,
      ])
      expect(settled._tag).toBe('Failure')
      expect(settled._tag === 'Failure' && settled.failure).toEqual(expect.objectContaining({ _tag: 'ForgeRequestFailed', message: expect.stringMatching(/may have/u) }))
      expect(calls.filter(call => call.operationName === 'PrCockpitClosePullRequest')).toHaveLength(1)
    }),
  )

  it.effect('P8 in-memory forge: closes an open pull request and answers done for one already closed', () =>
    Effect.gen(function* () {
      const forge = makeInMemoryForgeStrategy({
        viewer: 'ada',
        capabilities: { actions: ['merge', 'ready', 'close'], mergeMethods: ['squash'] },
        details: [makePullRequestDetail({ number: 7, headSha: head })],
      })
      expect(yield* forge.strategy.runAction(target, close)).toEqual({ _tag: 'Done' })
      const after = yield* forge.strategy.pullRequestDetail(target)
      expect(after.state).toBe('closed')
      expect(after.closedAt).not.toBeNull()
      expect(yield* forge.strategy.runAction(target, close)).toEqual({ _tag: 'Done' })
    }),
  )

  it.effect('P9 in-memory forge: refuses a viewer without the close permission', () =>
    Effect.gen(function* () {
      const forge = makeInMemoryForgeStrategy({
        viewer: 'ada',
        capabilities: { actions: ['merge', 'ready', 'close'], mergeMethods: ['squash'] },
        details: [makePullRequestDetail({ number: 7, headSha: head, merge: mergeFacts(['merge']) })],
      })
      const result = yield* forge.strategy.runAction(target, close)
      expect(result._tag).toBe('NotPermitted')
      expect((yield* forge.strategy.pullRequestDetail(target)).state).toBe('open')
    }),
  )

  it.effect('P10 service: runAction closes through the operation, and refuses before asking a forge that cannot close', () =>
    Effect.gen(function* () {
      const serverOver = (actions: ReadonlyArray<'merge' | 'ready' | 'close'>) =>
        Effect.gen(function* () {
          const forge = makeInMemoryForgeStrategy({
            viewer: 'ada',
            forgeName: 'GitHub',
            capabilities: { actions, mergeMethods: ['squash'] },
            details: [makePullRequestDetail({ number: 7, headSha: head })],
            pullRequests: [makePullRequestListEntry({ number: 7 })],
          })
          const server = yield* makeThreadLinksTestServer({ threads: [], origins: { '/work/octo-repo': makeRepositoryRef() }, forges: [forge] })
          return { server, forge }
        })
      const able = yield* serverOver(['merge', 'ready', 'close'])
      expect(yield* able.server.actions.run({ pullRequest: target, action: close })).toEqual({ _tag: 'Done' })
      expect(able.forge.actionRuns()).toHaveLength(1)

      const unable = yield* serverOver(['merge', 'ready'])
      const refusedOutcome = yield* unable.server.actions.run({ pullRequest: target, action: close })
      expect(refusedOutcome._tag).toBe('NotPermitted')
      expect(unable.forge.actionRuns()).toHaveLength(0)
    }),
  )
})
