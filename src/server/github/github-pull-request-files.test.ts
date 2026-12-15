import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { ForgeHost } from '../../domain/forge-repository.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../../testing/replaying-github-port.ts'
import type { RestReplay } from '../../testing/replaying-github-port.ts'
import { GitHubRequestFailed } from './github-port.ts'
import type { GitHubRestRequest } from './github-port.ts'
import { makeGitHubStrategy } from './github-strategy.ts'

const target = makePullRequestTarget(7)

const file = (filename: string, overrides: Readonly<Record<string, string | number>> = {}) => ({
  sha: 'bbcd538c8e72b8c175046e27cc8f907076331401',
  filename,
  status: 'modified',
  additions: 1,
  deletions: 0,
  changes: 1,
  ...overrides,
})

const pageOf = (count: number): RestReplay => ({ _tag: 'Answer', body: Array.from({ length: count }, (_, index) => file(`f${index}`)) })

const strategyWith = (answerRest: (request: GitHubRestRequest) => RestReplay) =>
  Effect.gen(function* () {
    const replaying = makeReplayingGitHubPort({ viewer: 'ada', answerRest })
    return { strategy: yield* makeGitHubStrategy(replaying.port), paths: () => replaying.restCalls().map(call => call.path) }
  })

const failure = (status: number): RestReplay => ({
  _tag: 'Failure',
  error: new GitHubRequestFailed({ host: ForgeHost.make('github.com'), status, message: `answered ${status}` }),
})

describe('GitHubStrategy.pullRequestFiles', () => {
  it.effect('maps each changed file, with no patch where GitHub gives none', () =>
    Effect.gen(function* () {
      const { strategy, paths } = yield* strategyWith(() => ({
        _tag: 'Answer',
        body: [
          file('src/queue.ts', { patch: '@@ -1 +1,2 @@\n one\n+two' }),
          file('src/new.ts', { status: 'renamed', previous_filename: 'src/old.ts', additions: 0 }),
          file('run.sh', { status: 'changed', additions: 0 }),
        ],
      }))

      expect(yield* strategy.pullRequestFiles(target)).toEqual({
        files: [
          { path: 'src/queue.ts', previousPath: null, status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@\n one\n+two' },
          { path: 'src/new.ts', previousPath: 'src/old.ts', status: 'renamed', additions: 0, deletions: 0, patch: null },
          { path: 'run.sh', previousPath: null, status: 'modified', additions: 0, deletions: 0, patch: null },
        ],
        truncated: false,
      })
      expect(paths()).toEqual(['/repos/octo-org/octo-repo/pulls/7/files?per_page=100&page=1'])
    }),
  )

  it.effect('reads page after page, and says when it stopped at 300 files', () =>
    Effect.gen(function* () {
      const two = yield* strategyWith(request => pageOf(request.path.endsWith('&page=1') ? 100 : 4))
      const many = yield* strategyWith(() => pageOf(100))

      const short = yield* two.strategy.pullRequestFiles(target)
      const long = yield* many.strategy.pullRequestFiles(target)

      expect([short.files.length, short.truncated, two.paths().length]).toEqual([104, false, 2])
      expect([long.files.length, long.truncated, many.paths().length]).toEqual([300, true, 3])
    }),
  )

  it.effect('reads again once on a GitHub timeout, and tells a missing pull request from a failure', () =>
    Effect.gen(function* () {
      const answers = [failure(502), { _tag: 'Answer', body: [] } as const]
      const slow = yield* strategyWith(() => answers.shift() ?? failure(500))
      const missing = yield* strategyWith(() => failure(404))
      const broken = yield* strategyWith(() => failure(500))

      expect(yield* slow.strategy.pullRequestFiles(target)).toEqual({ files: [], truncated: false })
      expect(yield* Effect.flip(missing.strategy.pullRequestFiles(target))).toMatchObject({ _tag: 'ForgePullRequestNotFound' })
      expect(yield* Effect.flip(broken.strategy.pullRequestFiles(target))).toMatchObject({ _tag: 'ForgeRequestFailed', message: 'answered 500' })
    }),
  )
})
