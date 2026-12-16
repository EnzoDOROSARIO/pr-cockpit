import { Context, Duration, Effect, Layer, Option, Schema } from 'effect'
import { ChildProcess, ChildProcessSpawner } from 'effect/process'
import { ForgeHost, RepositoryUnreadableReason } from '../../domain/forge-repository.ts'
import type { RepositoryRef } from '../../domain/forge-repository.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import { runProcessToCompletion } from '../process/run-process.ts'
import type { FinishedProcess } from '../process/run-process.ts'
import { parseGitRemoteUrl, sshDestinationOfRemoteUrl } from './git-remote-url.ts'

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

const HOSTNAME_LINE = /^hostname (?<hostName>\S+)\s*$/imu

/** `ssh -G` only reads configuration; a `Match exec` command in it may hang, and the list waits for every project's origin. */
const SSH_CONFIGURATION_TIMEOUT = Duration.seconds(5)

const decodeForgeHost = Schema.decodeUnknownOption(ForgeHost)

/**
 * The real host behind an SSH host alias (`Host github-work` with `HostName github.com` in `~/.ssh/config`), as `ssh -G`
 * resolves it without connecting. A host no alias covers resolves to itself; none when `ssh` is missing, fails or hangs.
 */
const resolveSshHostName = (spawner: ChildProcessSpawner.ChildProcessSpawner['Service'], sshDestination: string): Effect.Effect<Option.Option<ForgeHost>> =>
  // `--`: the destination comes from a repository's configuration; `sshDestinationOfRemoteUrl` refuses option-like ones too.
  runProcessToCompletion(
    spawner,
    ChildProcess.make('ssh', ['-G', '--', sshDestination], { stdin: 'ignore', forceKillAfter: '1 second' }),
    SSH_CONFIGURATION_TIMEOUT,
  ).pipe(
    Effect.map(finished =>
      finished.exitCode === 0 ? decodeForgeHost(HOSTNAME_LINE.exec(finished.stdout)?.groups?.hostName?.toLowerCase()) : Option.none<ForgeHost>(),
    ),
    Effect.catchTags({
      ProcessNotInstalled: () => Effect.succeed(Option.none<ForgeHost>()),
      ProcessRunFailed: () => Effect.succeed(Option.none<ForgeHost>()),
    }),
    Effect.withSpan('ssh -G', { attributes: { sshDestination } }),
  )

export const makeGitRepositories: Effect.Effect<RepositoriesShape, never, ChildProcessSpawner.ChildProcessSpawner | ForgeRegistry> = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const registry = yield* ForgeRegistry

  const forgeHostOf = (host: ForgeHost) => Option.map(registry.strategyForSshHost(host), strategy => strategy.host)

  /**
   * Asks `ssh` only about a host no forge serves: `~/.ssh/config` may send `github.com` itself to another name, and the
   * forge is already known.
   */
  const withRealHost = Effect.fnUntraced(function* (repository: RepositoryRef, remote: string) {
    const sshDestination = sshDestinationOfRemoteUrl(remote)
    if (Option.isNone(sshDestination)) {
      return repository
    }
    const written = forgeHostOf(repository.host)
    if (Option.isSome(written)) {
      return { ...repository, host: written.value }
    }
    const resolved = yield* resolveSshHostName(spawner, sshDestination.value)
    return Option.match(resolved, {
      onNone: () => repository,
      onSome: host => ({ ...repository, host: Option.getOrElse(forgeHostOf(host), () => host) }),
    })
  })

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
    return yield* withRealHost(repository, remote)
  })

  return Repositories.of({ originOf })
})

export const layerGitRepositories = Layer.effect(Repositories, makeGitRepositories)
