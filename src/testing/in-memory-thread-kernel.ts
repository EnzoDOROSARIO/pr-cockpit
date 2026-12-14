import { Effect, Option, Schema } from 'effect'
import type { WireError } from '@notrecode/kernel/errors'
import type { KernelShape } from '@notrecode/kernel/kernel-service'

/**
 * A kernel answering what PR Cockpit asks NOTREcode about threads, by operation id and in JSON, as the real kernel's
 * `invokeEncoded` answers another plugin: `threads.get`, `threads.list` (most recently updated first, `limit` a page,
 * an offset as cursor) and `workspaces.changes`. A thread's or a workspace's absence fails as the threads and workspace
 * plugins fail it: `OperationFailed` carrying their encoded `ThreadNotFound` or `WorkspaceNotFound`.
 */

/** One thread the kernel knows; times are epoch milliseconds. `workspaceBranch` left out: the thread has no workspace. */
export interface InMemoryThread {
  readonly id: string
  readonly title?: string
  readonly project: string | null
  readonly createdAt: number
  readonly updatedAt: number
  readonly archivedAt?: number | null
  /** The workspace's bookmark (`null` when it has none or several); left out when the thread has no workspace. */
  readonly workspaceBranch?: string | null | undefined
}

/** The kernel, the calls it received, and ways to change its threads between calls. */
export interface InMemoryThreadKernel {
  readonly kernel: Pick<KernelShape, 'invokeEncoded'>
  readonly calls: () => ReadonlyArray<{ readonly operation: string; readonly input: unknown }>
  /** Adds the thread, or replaces the one with its id. */
  readonly upsertThread: (thread: InMemoryThread) => void
  /** Deletes the thread, as `threads.purge` does. */
  readonly purgeThread: (threadId: string) => void
}

const encodedThread = (thread: InMemoryThread): Schema.Json => ({
  id: thread.id,
  title: thread.title ?? `Thread ${thread.id}`,
  project: thread.project,
  createdBy: { kind: 'human', id: 'ada' },
  createdAt: thread.createdAt,
  updatedAt: thread.updatedAt,
  archivedAt: thread.archivedAt ?? null,
  forkedFrom: null,
  importedFrom: null,
})

const operationFailed = (operationId: string, error: Schema.Json): WireError => ({
  _tag: 'OperationFailed',
  message: `${operationId} failed`,
  error,
})

/** What the kernel reads of each call's input (the threads and workspace contracts take more). */
const decodeThreadInput = Schema.decodeUnknownOption(Schema.Struct({ thread: Schema.String }))
const decodeListInput = Schema.decodeUnknownOption(
  Schema.Struct({
    includeArchived: Schema.optionalKey(Schema.Boolean),
    limit: Schema.optionalKey(Schema.Int),
    cursor: Schema.optionalKey(Schema.FiniteFromString),
  }),
)

/** The thread a call names; `''` when its input names none. */
const threadIdOf = (input: unknown): string =>
  Option.getOrElse(
    Option.map(decodeThreadInput(input), decoded => decoded.thread),
    () => '',
  )

export const makeInMemoryThreadKernel = (initial: ReadonlyArray<InMemoryThread>): InMemoryThreadKernel => {
  const threads = new Map(initial.map(thread => [thread.id, thread]))
  const calls: Array<{ readonly operation: string; readonly input: unknown }> = []

  const answer = (operationId: string, input: unknown): Effect.Effect<Schema.Json, WireError> => {
    switch (operationId) {
      case 'threads.get': {
        const thread = threads.get(threadIdOf(input))
        return thread === undefined
          ? Effect.fail(operationFailed(operationId, { _tag: 'ThreadNotFound', thread: threadIdOf(input), hint: 'List threads with threads.list.' }))
          : Effect.succeed(encodedThread(thread))
      }
      case 'threads.list': {
        const read: { readonly includeArchived?: boolean; readonly limit?: number; readonly cursor?: number } = Option.getOrElse(
          decodeListInput(input),
          () => ({}),
        )
        const includeArchived = read.includeArchived === true
        const limit = read.limit ?? 50
        const offset = read.cursor ?? 0
        const listed = [...threads.values()]
          .filter(thread => includeArchived || (thread.archivedAt ?? null) === null)
          .toSorted((left, right) => right.updatedAt - left.updatedAt)
        const page = listed.slice(offset, offset + limit)
        return Effect.succeed({ threads: page.map(encodedThread), next: offset + limit < listed.length ? String(offset + limit) : null, empty: [] })
      }
      case 'workspaces.changes': {
        const thread = threads.get(threadIdOf(input))
        return thread === undefined || thread.workspaceBranch === undefined
          ? Effect.fail(operationFailed(operationId, { _tag: 'WorkspaceNotFound', thread: threadIdOf(input), hint: 'Start a workspace.' }))
          : Effect.succeed({ workspace: `ws-${thread.id}`, base: 'main', branch: thread.workspaceBranch, ahead: 1, files: 2, conflicted: false })
      }
      default:
        return Effect.fail({ _tag: 'ResolutionError', message: `In-memory thread kernel serves no ${operationId}` })
    }
  }

  return {
    kernel: {
      invokeEncoded: (operationId, input) =>
        Effect.suspend(() => {
          calls.push({ operation: operationId, input })
          return answer(operationId, input)
        }),
    },
    calls: () => [...calls],
    upsertThread: thread => {
      threads.set(thread.id, thread)
    },
    purgeThread: threadId => {
      threads.delete(threadId)
    },
  }
}
