import { Context, Effect, Layer, Schema } from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'
import { RepositoryUnreadableReason } from '../../domain/forge-repository.ts'
import type { RepositoryRef } from '../../domain/forge-repository.ts'
import { runProcessToCompletion } from '../process/run-process.ts'
import type { FinishedProcess } from '../process/run-process.ts'
import { parseGitRemoteUrl } from './git-remote-url.ts'

/** A project's repository could not be read from its git `origin` remote; `reason` says why. */
export class RepositoryUnreadable extends Schema.TaggedError<RepositoryUnreadable, { readonly brand: unique symbol }>()('RepositoryUnreadable', {
  projectPath: Schema.String,
  reason: RepositoryUnreadableReason,
  message: Schema.String,
}) {}

/** Finds the forge repository behind a NOTREcode project folder. */
export interface RepositoriesShape {
  /** The repository the project's git `origin` remote points at. */
  readonly originOf: (projectPath: string) => Effect.Effect<RepositoryRef, RepositoryUnreadable>
}

/** Project folder → forge repository, read from git. A fork's parent is the forge's to report (`ForgeStrategy.forkParent`). */
export class Repositories extends Context.Service<Repositories, RepositoriesShape>()('pr-cockpit/server/repositories/Repositories') {}

/** What git's failure to print the origin means, from its exit code and message. */
const unreadableFromGitFailure = (projectPath: string, finished: FinishedProcess): RepositoryUnreadable => {
  const stderr = finished.stderr.trim()
  if (/not a git repository|cannot change to/iu.test(stderr)) {
    return new RepositoryUnreadable({ projectPath, reason: 'not-a-repository', message: `Project folder is not a git repository: ${projectPath}` })
  }
  if (finished.exitCode === 2 || /no such remote/iu.test(stderr)) {
    return new RepositoryUnreadable({ projectPath, reason: 'no-origin', message: `Project repository has no origin remote: ${projectPath}` })
  }
  return new RepositoryUnreadable({
    projectPath,
    reason: 'git-failed',
    message: `Project origin remote unreadable: git exited ${finished.exitCode} in ${projectPath}: ${stderr.slice(0, 300)}`,
  })
}

/** `Repositories` read with `git -C <project> remote get-url origin`, which git answers even for a folder that moved. */
export const makeGitRepositories: Effect.Effect<RepositoriesShape, never, ChildProcessSpawner.ChildProcessSpawner> = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

  const originOf = Effect.fn('Repositories.originOf')(function* (projectPath: string) {
    const finished = yield* runProcessToCompletion(
      spawner,
      ChildProcess.make('git', ['-C', projectPath, 'remote', 'get-url', 'origin'], { stdin: 'ignore', forceKillAfter: '1 second' }),
    ).pipe(
      Effect.catchTags({
        ProcessNotInstalled: () =>
          Effect.fail(
            new RepositoryUnreadable({ projectPath, reason: 'git-unavailable', message: 'Project origin remote unreadable: git is not on the PATH' }),
          ),
        ProcessRunFailed: error => Effect.fail(new RepositoryUnreadable({ projectPath, reason: 'git-failed', message: error.message })),
      }),
    )
    if (finished.exitCode !== 0) {
      return yield* unreadableFromGitFailure(projectPath, finished)
    }
    const remote = finished.stdout.trim()
    return yield* Effect.fromOption(
      parseGitRemoteUrl(remote),
      () =>
        new RepositoryUnreadable({
          projectPath,
          reason: 'unrecognized-remote',
          message: `Project origin names no forge repository: ${remote} (${projectPath})`,
        }),
    )
  })

  return Repositories.of({ originOf })
})

/** `Repositories` backed by git, with the host's `ChildProcessSpawner` still to provide. */
export const layerGitRepositories = Layer.effect(Repositories, makeGitRepositories)
