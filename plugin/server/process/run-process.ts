import { Duration, Effect, Option, Schema, Stream } from 'effect'
import type { ChildProcess, ChildProcessSpawner } from 'effect/process'

/** How a finished process ended: its exit code and what it printed, each capped at `outputLimit` characters. */
export interface FinishedProcess {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

/** The executable is not installed (not on the `PATH`): the spawn failed before anything ran. */
export class ProcessNotInstalled extends Schema.TaggedError<ProcessNotInstalled, { readonly brand: unique symbol }>()('ProcessNotInstalled', {
  executable: Schema.String,
  message: Schema.String,
}) {}

/** The process could not be run to the end: a spawn or pipe failure, or it ran past its timeout. */
export class ProcessRunFailed extends Schema.TaggedError<ProcessRunFailed, { readonly brand: unique symbol }>()('ProcessRunFailed', {
  executable: Schema.String,
  message: Schema.String,
}) {}

/** Enough for a remote URL or a token; a process printing more is cut, not buffered without bound. */
const outputLimit = 64_000

const collectText = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  Stream.runFold(
    Stream.decodeText(stream),
    () => '',
    (text, chunk) => (text.length > outputLimit ? text : text + chunk),
  )

/**
 * Runs a command to its end and returns its exit code and output, whatever the code: the caller decides what a code
 * means. A missing executable is `ProcessNotInstalled`; anything else that stops it finishing is `ProcessRunFailed`.
 * The output is never logged, so a command that prints a secret (`gh auth token`) keeps it in the returned value only.
 */
export const runProcessToCompletion = (
  spawner: ChildProcessSpawner.ChildProcessSpawner['Service'],
  command: ChildProcess.StandardCommand,
  timeout: Duration.Input = Duration.seconds(30),
): Effect.Effect<FinishedProcess, ProcessNotInstalled | ProcessRunFailed> =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(command)
      const [exitCode, stdout, stderr] = yield* Effect.all([handle.exitCode, collectText(handle.stdout), collectText(handle.stderr)], {
        concurrency: 'unbounded',
      })
      return { exitCode: Number(exitCode), stdout, stderr }
    }),
  ).pipe(
    Effect.timeoutOption(timeout),
    Effect.mapError(error =>
      error.reason._tag === 'NotFound'
        ? new ProcessNotInstalled({ executable: command.command, message: `Process not installed: ${command.command} is not on the PATH` })
        : new ProcessRunFailed({ executable: command.command, message: `Process run failed: ${command.command}: ${error.message}` }),
    ),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new ProcessRunFailed({ executable: command.command, message: `Process run failed: ${command.command} timed out` })),
        onSome: Effect.succeed,
      }),
    ),
    Effect.withSpan('process run', { attributes: { executable: command.command } }),
  )
