import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { ChildProcessSpawner } from 'effect/process'
import { makeScriptedChildProcessSpawner } from '../../testing/scripted-child-process-spawner.ts'
import type { ScriptedProcess } from '../../testing/scripted-child-process-spawner.ts'
import { makeGitRepositories } from './repositories.ts'

const originOf = (answer: ScriptedProcess) => {
  const scripted = makeScriptedChildProcessSpawner(() => answer)
  return Effect.flatMap(makeGitRepositories, repositories => repositories.originOf('/work/octo-repo')).pipe(
    Effect.map(repository => ({ repository, spawned: scripted.spawned() })),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, scripted.spawner),
  )
}

describe('Repositories.originOf', () => {
  it.effect("reads the repository from the project's origin remote", () =>
    Effect.gen(function* () {
      const { repository, spawned } = yield* originOf({ _tag: 'Exited', exitCode: 0, stdout: 'git@github.com:octo-org/octo-repo.git\n' })

      expect(repository).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
      expect(spawned).toEqual([{ command: 'git', args: ['-C', '/work/octo-repo', 'remote', 'get-url', 'origin'], cwd: undefined }])
    }),
  )

  it.effect('reports a folder that is not a git repository', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        originOf({ _tag: 'Exited', exitCode: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git' }),
      )

      expect(error).toMatchObject({ _tag: 'RepositoryUnreadable', projectPath: '/work/octo-repo', reason: 'not-a-repository' })
    }),
  )

  it.effect('reports a repository without an origin remote', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(originOf({ _tag: 'Exited', exitCode: 2, stderr: "error: No such remote 'origin'" }))

      expect(error.reason).toBe('no-origin')
    }),
  )

  it.effect('reports an origin that names no forge repository', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(originOf({ _tag: 'Exited', exitCode: 0, stdout: '/srv/git/octo-repo.git\n' }))

      expect(error.reason).toBe('unrecognized-remote')
    }),
  )

  it.effect('reports git missing from the PATH', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(originOf({ _tag: 'NotInstalled' }))

      expect(error.reason).toBe('git-unavailable')
    }),
  )
})
