import { Context, Effect, Option, Schema } from 'effect'
import type { WireError } from '@notrecode/kernel/errors'
import type { KernelShape } from '@notrecode/kernel/kernel-service'
import { ThreadId } from '../../domain/thread-pull-request-link.ts'

export class ThreadWorkspaceFailed extends Schema.TaggedError<ThreadWorkspaceFailed, { readonly brand: unique symbol }>()('ThreadWorkspaceFailed', {
  message: Schema.String,
}) {}

export const ProjectVcs = Schema.NullOr(Schema.Literals(['jj', 'git', 'multi']))
export type ProjectVcs = typeof ProjectVcs.Type

export interface StartedWorkspaceThread {
  readonly threadId: ThreadId
  readonly title: string
  readonly workspacePath: string
  readonly base: string
}

export interface ThreadWorkspacesShape {
  readonly projectVcs: (project: string) => Effect.Effect<ProjectVcs, ThreadWorkspaceFailed>
  readonly fetchRemote: (input: { readonly project: string; readonly remote: string }) => Effect.Effect<void, ThreadWorkspaceFailed>
  readonly startThread: (input: {
    readonly title: string
    readonly project: string
    readonly base: string
  }) => Effect.Effect<StartedWorkspaceThread, ThreadWorkspaceFailed>
}

export class ThreadWorkspaces extends Context.Service<ThreadWorkspaces, ThreadWorkspacesShape>()('pr-cockpit/server/workspaces/ThreadWorkspaces') {}

const StartOptionsAnswer = Schema.Struct({ vcs: ProjectVcs })
const StartThreadAnswer = Schema.Struct({
  thread: Schema.Struct({ id: ThreadId, title: Schema.String }),
  workspace: Schema.Struct({ path: Schema.String, base: Schema.String }),
})
const OperationErrorFields = Schema.Struct({
  _tag: Schema.String,
  message: Schema.optionalKey(Schema.String),
  stderr: Schema.optionalKey(Schema.String),
  output: Schema.optionalKey(Schema.String),
  hint: Schema.optionalKey(Schema.String),
})

const decodeStartOptions = Schema.decodeUnknownEffect(StartOptionsAnswer)
const decodeStartThread = Schema.decodeUnknownEffect(StartThreadAnswer)
const decodeOperationError = Schema.decodeUnknownOption(OperationErrorFields)

const ERROR_TEXT_MAX_LENGTH = 400

const operationErrorText = (error: typeof OperationErrorFields.Type): string => {
  const said = [error.message, error.stderr, error.output].find(text => text !== undefined && text.trim() !== '')?.trim() ?? error._tag
  const text = said.length <= ERROR_TEXT_MAX_LENGTH ? said : `${said.slice(0, ERROR_TEXT_MAX_LENGTH)}…`
  return error.hint === undefined || error.hint.trim() === '' ? text : `${text} ${error.hint.trim()}`
}

export const describeWireError = (error: WireError): string =>
  Option.match(error._tag === 'OperationFailed' ? decodeOperationError(error.error) : Option.none(), {
    onNone: () => `${error._tag}: ${error.message}`,
    onSome: operationErrorText,
  })

const failedTo = (what: string) => (error: WireError | Schema.SchemaError) =>
  new ThreadWorkspaceFailed({
    message: `${what}: ${error._tag === 'SchemaError' ? `unexpected answer: ${error.message}` : describeWireError(error)}`,
  })

export const makeKernelThreadWorkspaces = (kernel: Pick<KernelShape, 'invokeEncoded'>): ThreadWorkspacesShape =>
  ThreadWorkspaces.of({
    projectVcs: project =>
      kernel.invokeEncoded('workspaces.startOptions', { project }).pipe(
        Effect.flatMap(decodeStartOptions),
        Effect.map(answer => answer.vcs),
        Effect.mapError(failedTo(`NOTREcode could not read the repository of ${project}`)),
        Effect.withSpan('ThreadWorkspaces.projectVcs'),
      ),
    fetchRemote: ({ project, remote }) =>
      kernel
        .invokeEncoded('vcs.fetch', { root: project, remote })
        .pipe(Effect.asVoid, Effect.mapError(failedTo(`NOTREcode could not fetch ${remote} in ${project}`)), Effect.withSpan('ThreadWorkspaces.fetchRemote')),
    startThread: ({ title, project, base }) =>
      kernel.invokeEncoded('workspaces.startThread', { title, project, base }).pipe(
        Effect.flatMap(decodeStartThread),
        Effect.map((answer): StartedWorkspaceThread => ({
          threadId: answer.thread.id,
          title: answer.thread.title,
          workspacePath: answer.workspace.path,
          base: answer.workspace.base,
        })),
        Effect.mapError(failedTo(`NOTREcode could not start a thread in a new workspace from ${base}`)),
        Effect.withSpan('ThreadWorkspaces.startThread'),
      ),
  })
