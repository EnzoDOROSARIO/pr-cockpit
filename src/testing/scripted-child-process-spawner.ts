import { Effect, PlatformError, Redacted, Sink, Stream } from 'effect'
import { ChildProcessSpawner } from 'effect/process'

/** A command as a test sees it: the executable, its arguments as text, and the working directory. */
export interface SpawnedCommand {
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string | undefined
}

/** What a scripted command does: exit with output, or fail to start because the executable is not installed. */
export type ScriptedProcess =
  | { readonly _tag: 'Exited'; readonly exitCode: number; readonly stdout?: string; readonly stderr?: string }
  | { readonly _tag: 'NotInstalled' }

/** A `ChildProcessSpawner` that runs nothing and the commands it was asked to run, in order. */
export interface ScriptedChildProcessSpawner {
  readonly spawner: ChildProcessSpawner.ChildProcessSpawner['Service']
  readonly spawned: () => ReadonlyArray<SpawnedCommand>
}

const encodeText = (text: string | undefined) => Stream.make(new TextEncoder().encode(text ?? ''))

/**
 * A `ChildProcessSpawner` whose processes are answered by `script` instead of the operating system, for tests of code
 * that runs `git` or `gh`. A `NotInstalled` answer fails the spawn the way Node does for a missing executable
 * (`PlatformError` with a `NotFound` reason).
 */
export const makeScriptedChildProcessSpawner = (script: (command: SpawnedCommand) => ScriptedProcess): ScriptedChildProcessSpawner => {
  const spawned: Array<SpawnedCommand> = []
  const spawner = ChildProcessSpawner.make(command =>
    Effect.suspend(() => {
      if (command._tag !== 'StandardCommand') {
        return Effect.die(new Error(`Scripted spawner runs single commands only, got ${command._tag}`))
      }
      const seen: SpawnedCommand = {
        command: command.command,
        args: command.args.map(arg => (Redacted.isRedacted(arg) ? Redacted.value(arg) : arg)),
        cwd: command.options.cwd,
      }
      spawned.push(seen)
      const result = script(seen)
      if (result._tag === 'NotInstalled') {
        return Effect.fail(
          PlatformError.systemError({
            _tag: 'NotFound',
            module: 'ChildProcess',
            method: 'spawn',
            description: `spawn ${seen.command} ENOENT`,
            syscall: 'spawn',
          }),
        )
      }
      return Effect.succeed(
        ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(result.exitCode)),
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          stdin: Sink.drain,
          stdout: encodeText(result.stdout),
          stderr: encodeText(result.stderr),
          all: Stream.concat(encodeText(result.stdout), encodeText(result.stderr)),
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
          unref: Effect.succeed(Effect.void),
        }),
      )
    }),
  )
  return { spawner, spawned: () => [...spawned] }
}
