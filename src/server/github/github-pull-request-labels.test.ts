import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { ForgeHost } from '../../domain/forge-repository.ts'
import type { PullRequestLabelsChange } from '../../domain/pull-request-labels.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../../testing/replaying-github-port.ts'
import type { GraphqlReplay, RestReplay } from '../../testing/replaying-github-port.ts'
import { GitHubAuthUnavailable, GitHubRequestFailed } from './github-port.ts'
import { GITHUB_LABEL_CANDIDATES_QUERY } from './github-pull-request-labels.ts'
import { makeGitHubStrategy } from './github-strategy.ts'

const host = ForgeHost.make('github.com')
const target = makePullRequestTarget(7)

const replaying = (answers: ReadonlyArray<GraphqlReplay>, answerRest?: (path: string, method: string) => RestReplay | undefined) =>
  Effect.gen(function* () {
    let next = 0
    const port = makeReplayingGitHubPort({
      viewer: 'ada',
      answer: call => {
        const answer = answers[next]
        next += 1
        return answer ?? { _tag: 'Failure', error: new GitHubRequestFailed({ host, status: 400, message: `One call too many: ${call.operationName}` }) }
      },
      ...(answerRest === undefined ? null : { answerRest: request => answerRest(request.path, request.method) ?? { _tag: 'Answer', body: {} } }),
    })
    return { strategy: yield* makeGitHubStrategy(port.port), port }
  })

const labelNode = (name: string, color: string, description: string | null = null) => ({ name, color, description })

const candidatesAnswer = (options: {
  readonly labels?: ReadonlyArray<ReturnType<typeof labelNode>>
  readonly hasNextPage?: boolean
  readonly applied?: ReadonlyArray<{ readonly name: string; readonly color: string }>
}): GraphqlReplay => ({
  _tag: 'Answer',
  data: {
    repository: {
      labels: {
        pageInfo: { hasNextPage: options.hasNextPage ?? false },
        nodes: options.labels ?? [],
      },
      pullRequest: {
        labels: { nodes: options.applied ?? [] },
      },
    },
  },
})

const failure = (status: number | null, message: string, refusal?: string): RestReplay => ({
  _tag: 'Failure',
  error: new GitHubRequestFailed({
    host,
    status,
    message,
    ...(refusal === undefined ? null : { refusal }),
  }),
})

describe('GitHubStrategy.labelCandidates', () => {
  it.effect('asks for the first 100 repository labels sorted by name and the pull request’s applied labels', () =>
    Effect.gen(function* () {
      const { strategy, port } = yield* replaying([candidatesAnswer({})])
      yield* strategy.labelCandidates(target)
      expect(port.graphqlCalls()).toEqual([{ operationName: 'PrCockpitLabelCandidates', variables: { owner: 'octo-org', name: 'octo-repo', number: 7 } }])
      expect(GITHUB_LABEL_CANDIDATES_QUERY).toContain('labels(first: 100')
      expect(GITHUB_LABEL_CANDIDATES_QUERY).toContain('orderBy: {field: NAME, direction: ASC}')
      expect(GITHUB_LABEL_CANDIDATES_QUERY).toContain('nodes { name color description }')
      expect(GITHUB_LABEL_CANDIDATES_QUERY).toContain('pageInfo { hasNextPage }')
    }),
  )

  it.effect('keeps names with spaces, slash and emoji, puts applied labels missing from the repository page first, and reports hasMore', () =>
    Effect.gen(function* () {
      const { strategy } = yield* replaying([
        candidatesAnswer({
          labels: [labelNode('area/web', '0000ff', 'The web area'), labelNode('good first issue', '00ff00'), labelNode('🎉 party', 'ff00ff')],
          applied: [
            { name: '🎉 party', color: 'ff00ff' },
            { name: 'applied/but/not/on/page', color: '123456' },
          ],
          hasNextPage: true,
        }),
      ])
      const found = yield* strategy.labelCandidates(target)
      expect(found).toEqual({
        labels: [
          { name: 'applied/but/not/on/page', color: '123456', description: null },
          { name: 'area/web', color: '0000ff', description: 'The web area' },
          { name: 'good first issue', color: '00ff00', description: null },
          { name: '🎉 party', color: 'ff00ff', description: null },
        ],
        hasMore: true,
      })
    }),
  )

  it.effect('reports a missing pull request, unreadable answer and sign-in failure', () =>
    Effect.gen(function* () {
      const missing = yield* replaying([
        {
          _tag: 'Answer',
          data: { repository: null },
          errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a Repository' }],
        },
      ])
      expect((yield* Effect.flip(missing.strategy.labelCandidates(target)))._tag).toBe('ForgePullRequestNotFound')

      const unreadable = yield* replaying([{ _tag: 'Answer', data: null }])
      expect((yield* Effect.flip(unreadable.strategy.labelCandidates(target)))._tag).toBe('ForgeRequestFailed')

      const signedOut = yield* replaying([
        { _tag: 'Failure', error: new GitHubAuthUnavailable({ host, reason: 'signed-out', message: 'No GitHub account is signed in' }) },
      ])
      expect((yield* Effect.flip(signedOut.strategy.labelCandidates(target)))._tag).toBe('ForgeSignInRequired')
    }),
  )
})

describe('GitHubStrategy.changeLabels', () => {
  it.effect('adds labels together first, then takes each label off one at a time with its name encoded', () =>
    Effect.gen(function* () {
      const { strategy, port } = yield* replaying([], () => ({ _tag: 'Answer', body: {} }))
      const change: PullRequestLabelsChange = {
        add: ['good first issue', 'area/web', '🎉 ship'],
        remove: ['area/web', '🎉 party'],
      }
      expect(yield* strategy.changeLabels(target, change)).toEqual({ _tag: 'Done' })
      expect(port.restCalls()).toEqual([
        {
          method: 'POST',
          path: '/repos/octo-org/octo-repo/issues/7/labels',
          body: { labels: ['good first issue', 'area/web', '🎉 ship'] },
        },
        { method: 'DELETE', path: '/repos/octo-org/octo-repo/issues/7/labels/area%2Fweb' },
        { method: 'DELETE', path: '/repos/octo-org/octo-repo/issues/7/labels/%F0%9F%8E%89%20party' },
      ])
    }),
  )

  it.effect('sends nothing when nothing changed, and treats a 404 on a removal as already off', () =>
    Effect.gen(function* () {
      const { strategy, port } = yield* replaying([], (path, method) =>
        method === 'DELETE' && path.endsWith('missing') ? failure(404, 'Not Found') : { _tag: 'Answer', body: {} },
      )
      expect(yield* strategy.changeLabels(target, { add: [], remove: [] })).toEqual({ _tag: 'Done' })
      expect(port.restCalls()).toEqual([])
      expect(yield* strategy.changeLabels(target, { add: [], remove: ['missing'] })).toEqual({ _tag: 'Done' })
    }),
  )

  it.effect('answers not permitted when GitHub forbids the addition and blocked when it rejects it', () =>
    Effect.gen(function* () {
      const forbidden = yield* replaying([], () => failure(403, 'Forbidden', 'ada may not change labels'))
      expect(yield* forbidden.strategy.changeLabels(target, { add: ['bug'], remove: [] })).toEqual({
        _tag: 'NotPermitted',
        message: 'ada may not change labels',
      })

      const rejected = yield* replaying([], () => failure(422, 'Unprocessable', 'Validation Failed'))
      expect(yield* rejected.strategy.changeLabels(target, { add: ['does-not-exist'], remove: [] })).toEqual({
        _tag: 'Blocked',
        message: 'Validation Failed',
      })

      const missing = yield* replaying([], () => failure(404, 'Not Found'))
      expect((yield* Effect.flip(missing.strategy.changeLabels(target, { add: ['bug'], remove: [] })))._tag).toBe('ForgePullRequestNotFound')
    }),
  )

  it.effect('keeps the other changes of the batch when one removal is refused', () =>
    Effect.gen(function* () {
      const { strategy } = yield* replaying([], (path, method) =>
        method === 'DELETE' && path.endsWith('locked') ? failure(403, 'Forbidden', 'Label is locked') : { _tag: 'Answer', body: {} },
      )
      const result = yield* strategy.changeLabels(target, { add: ['bug'], remove: ['locked', 'gone'] })
      expect(result).toEqual({
        _tag: 'PartlyChanged',
        refused: [{ name: 'locked', change: 'remove', message: 'Label is locked' }],
      })
    }),
  )
})
