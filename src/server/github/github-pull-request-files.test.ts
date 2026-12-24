import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { ForgeHost } from '../../domain/forge-repository.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../../testing/replaying-github-port.ts'
import type { GraphqlReplay, RestReplay } from '../../testing/replaying-github-port.ts'
import { GitHubRequestFailed } from './github-port.ts'
import type { GitHubRestRequest } from './github-port.ts'
import { makeGitHubStrategy } from './github-strategy.ts'

const target = makePullRequestTarget(7)
const head = 'df52a2691ec8df8e545c0762920b09795c74d3d2'

const file = (filename: string, overrides: Readonly<Record<string, string | number>> = {}) => ({
  sha: 'bbcd538c8e72b8c175046e27cc8f907076331401',
  filename,
  status: 'modified',
  additions: 1,
  deletions: 0,
  changes: 1,
  contents_url: `https://api.github.com/repos/octo-org/octo-repo/contents/${encodeURIComponent(filename)}?ref=${head}`,
  ...overrides,
})

/** GitHub names a commit other than the head in the address of a removed file. */
const removedFile = (filename: string) =>
  file(filename, { status: 'removed', contents_url: `https://api.github.com/repos/octo-org/octo-repo/contents/${filename}?ref=before-removal` })

const answerOf = (...body: ReadonlyArray<unknown>): RestReplay => ({ _tag: 'Answer', body })

const headAnswer = (headRefOid: string): GraphqlReplay => ({
  _tag: 'Answer',
  data: { repository: { pullRequest: { id: 'PR_7', state: 'OPEN', isDraft: false, headRefOid } } },
})

const pageOf = (count: number): RestReplay => ({ _tag: 'Answer', body: Array.from({ length: count }, (_, index) => file(`f${index}`)) })

const strategyWith = (answerRest: (request: GitHubRestRequest) => RestReplay, answerHead: () => GraphqlReplay = () => failure(500)) =>
  Effect.gen(function* () {
    const replaying = makeReplayingGitHubPort({ viewer: 'ada', answerRest, answer: answerHead })
    return {
      strategy: yield* makeGitHubStrategy(replaying.port),
      paths: () => replaying.restCalls().map(call => call.path),
      headReads: () => replaying.graphqlCalls().length,
    }
  })

const failure = (status: number): Extract<RestReplay, { readonly _tag: 'Failure' }> => ({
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
        headSha: head,
      })
      expect(paths()).toEqual(['/repos/octo-org/octo-repo/pulls/7/files?per_page=100&page=1'])
    }),
  )

  it.effect('answers the commit of the first page when commits were pushed between two, and none for a pull request that changes nothing', () =>
    Effect.gen(function* () {
      const pushed = yield* strategyWith(request =>
        request.path.endsWith('&page=1')
          ? pageOf(100)
          : { _tag: 'Answer', body: [file('last.ts', { contents_url: 'https://api.github.com/repos/octo-org/octo-repo/contents/last.ts?ref=pushed' })] },
      )
      const empty = yield* strategyWith(() => pageOf(0))

      expect((yield* pushed.strategy.pullRequestFiles(target)).headSha).toBe(head)
      expect((yield* empty.strategy.pullRequestFiles(target)).headSha).toBeNull()
    }),
  )

  it.effect('takes the commit from no removed file', () =>
    Effect.gen(function* () {
      const { strategy, headReads } = yield* strategyWith(() => answerOf(removedFile('a.ts'), file('b.ts')))

      expect((yield* strategy.pullRequestFiles(target)).headSha).toBe(head)
      expect(headReads()).toBe(0)
    }),
  )

  it.effect('reads the head, then the files again, when a pull request only removes files, so that the commit is never newer than the diffs', () =>
    Effect.gen(function* () {
      // Somebody pushes a removal right after the head is read.
      let pushed = false
      const { strategy, paths, headReads } = yield* strategyWith(
        () => (pushed ? answerOf(removedFile('a.ts'), removedFile('b.ts')) : answerOf(removedFile('a.ts'))),
        () => {
          pushed = true
          return headAnswer(head)
        },
      )

      const read = yield* strategy.pullRequestFiles(target)
      expect(read.headSha).toBe(head)
      expect(read.files.map(({ path }) => path)).toEqual(['a.ts', 'b.ts'])
      expect([paths().length, headReads()]).toEqual([2, 1])
    }),
  )

  it.effect('takes no commit from a later page when the first one only holds removed files', () =>
    Effect.gen(function* () {
      const removed = answerOf(...Array.from({ length: 100 }, (_, index) => removedFile(`f${index}`)))
      const later = answerOf(file('last.ts', { contents_url: 'https://api.github.com/repos/octo-org/octo-repo/contents/last.ts?ref=pushed' }))
      const { strategy, paths } = yield* strategyWith(
        request => (request.path.endsWith('&page=1') ? removed : later),
        () => headAnswer(head),
      )

      const read = yield* strategy.pullRequestFiles(target)
      expect([read.headSha, read.files.length, paths().length]).toEqual([head, 101, 3])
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

      expect(yield* slow.strategy.pullRequestFiles(target)).toEqual({ files: [], headSha: null, truncated: false })
      expect(yield* Effect.flip(missing.strategy.pullRequestFiles(target))).toMatchObject({ _tag: 'ForgePullRequestNotFound' })
      expect(yield* Effect.flip(broken.strategy.pullRequestFiles(target))).toMatchObject({ _tag: 'ForgeRequestFailed', message: 'answered 500' })
    }),
  )
})
