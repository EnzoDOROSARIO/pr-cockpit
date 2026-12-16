import { Context, Effect, Layer, Option, Schema } from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'
import { ForgeHost, RepositoryUnreadableReason } from '../../domain/forge-repository.ts'
import type { RepositoryRef } from '../../domain/forge-repository.ts'
import { runProcessToCompletion } from '../process/run-process.ts'
import type { FinishedProcess } from '../process/run-process.ts'
import { parseGitRemoteUrl, sshHostOfGitRemote } from './git-remote-url.ts'

/** The `hostname` line of `ssh -G`, which prints the configuration ssh would use for a host. */
const SSH_CONFIG_HOST_NAME = /^hostname\s+(?<hostName>\S+)\s*$/mu

const decodeForgeHost = Schema.decodeUnknownOption(ForgeHost)

const hostNameFromSshConfig = (finished: FinishedProcess): Option.Option<ForgeHost> =>
  finished.exitCode === 0
    ? Option.flatMap(Option.fromNullishOr(SSH_CONFIG_HOST_NAME.exec(finished.stdout)?.groups?.hostName), hostName => decodeForgeHost(hostName.toLowerCase()))
    : Option.none()

export class RepositoryUnreadable extends Schema.TaggedError<RepositoryUnreadable, { readonly brand: unique symbol }>()('RepositoryUnreadable', {
  projectPath: Schema.String,
  reason: RepositoryUnreadableReason,
  message: Schema.String,
}) {}

export interface RepositoriesShape {
  readonly originOf: (projectPath: string) => Effect.Effect<RepositoryRef, RepositoryUnreadable>
}

export class Repositories extends Context.Service<Repositories, RepositoriesShape>()('pr-cockpit/server/repositories/Repositories') {}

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

export const makeGitRepositories: Effect.Effect<RepositoriesShape, never, ChildProcessSpawner.ChildProcessSpawner> = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

  // An SSH remote may name a `~/.ssh/config` alias (`git@github-work:owner/name.git`, the usual setup for several
  // accounts on one forge), which no forge strategy serves. Without ssh, or when it cannot tell, the remote's host stands.
  const sshHostNameOf = (host: string) =>
    runProcessToCompletion(spawner, ChildProcess.make('ssh', ['-G', '--', host], { stdin: 'ignore', forceKillAfter: '1 second' })).pipe(
      Effect.map(hostNameFromSshConfig),
      Effect.orElseSucceed(() => Option.none<ForgeHost>()),
    )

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
    const repository = yield* Effect.fromOption(
      parseGitRemoteUrl(remote),
      () =>
        new RepositoryUnreadable({
          projectPath,
          reason: 'unrecognized-remote',
          message: `Project origin names no forge repository: ${remote} (${projectPath})`,
        }),
    )
    const sshHostName = yield* Option.match(sshHostOfGitRemote(remote), { onNone: () => Effect.succeedNone, onSome: sshHostNameOf })
    return Option.match(sshHostName, { onNone: () => repository, onSome: host => ({ ...repository, host }) })
  })

  return Repositories.of({ originOf })
})

export const layerGitRepositories = Layer.effect(Repositories, makeGitRepositories)
