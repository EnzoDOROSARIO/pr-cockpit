import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { ChildProcessSpawner } from 'effect/process'
import { makeScriptedChildProcessSpawner } from '../../testing/scripted-child-process-spawner.ts'
import type { ScriptedProcess } from '../../testing/scripted-child-process-spawner.ts'
import { makeGitRepositories } from './repositories.ts'

const noSshConfig: ScriptedProcess = { _tag: 'Exited', exitCode: 0, stdout: '' }

const originOf = (answer: ScriptedProcess, sshAnswer: ScriptedProcess = noSshConfig) => {
  const scripted = makeScriptedChildProcessSpawner(command => (command.command === 'ssh' ? sshAnswer : answer))
  return Effect.flatMap(makeGitRepositories, repositories => repositories.originOf('/work/octo-repo')).pipe(
    Effect.map(repository => ({ repository, spawned: scripted.spawned() })),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, scripted.spawner),
  )
}

describe('Repositories.originOf', () => {
  it.effect("reads the repository from the project's origin remote", () =>
    Effect.gen(function* () {
      const { repository, spawned } = yield* originOf({ _tag: 'Exited', exitCode: 0, stdout: 'https://github.com/octo-org/octo-repo.git\n' })

      expect(repository).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
      expect(spawned).toEqual([{ command: 'git', args: ['-C', '/work/octo-repo', 'remote', 'get-url', 'origin'], cwd: undefined }])
    }),
  )

  it.effect('resolves the host of an SSH remote through the ssh configuration, so an alias reads as its forge', () =>
    Effect.gen(function* () {
      const { repository, spawned } = yield* originOf(
        { _tag: 'Exited', exitCode: 0, stdout: 'git@github-work:octo-org/octo-repo.git\n' },
        { _tag: 'Exited', exitCode: 0, stdout: 'user git\nhostname GitHub.com\nport 22\n' },
      )

      expect(repository).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
      expect(spawned.at(-1)).toEqual({ command: 'ssh', args: ['-G', '--', 'github-work'], cwd: undefined })
    }),
  )

  it.effect("keeps the SSH remote's own host when ssh is missing, fails or names no host", () =>
    Effect.gen(function* () {
      const remote: ScriptedProcess = { _tag: 'Exited', exitCode: 0, stdout: 'ssh://git@github-work/octo-org/octo-repo.git\n' }

      for (const sshAnswer of [{ _tag: 'NotInstalled' }, { _tag: 'Exited', exitCode: 255, stderr: 'bad configuration' }, noSshConfig] as const) {
        const { repository } = yield* originOf(remote, sshAnswer)
        expect(repository.host).toBe('github-work')
      }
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
