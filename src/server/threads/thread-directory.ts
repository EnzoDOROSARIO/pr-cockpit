import { Context, Effect, Option, Schema } from 'effect'
import type { WireError } from '@notrecode/kernel/errors'
import type { KernelShape } from '@notrecode/kernel/kernel-service'
import { ThreadId } from '../../domain/thread-pull-request-link.ts'

/**
 * NOTREcode's threads as PR Cockpit's thread links read them: one thread (does it still exist, which project, when it
 * was created), the unarchived threads the sweep looks through, and a thread workspace's branch. Read through the kernel
 * by operation id (`threads.get`, `threads.list`, `workspaces.changes`): PR Cockpit imports no other plugin's contracts,
 * so it decodes the fields it reads with Schemas of its own.
 */

/** A thread as the thread links read it; times are epoch milliseconds. */
export interface ThreadSummary {
  readonly id: ThreadId
  /** The thread's title, as its tab and the thread list show it. */
  readonly title: string
  /** The thread's project folder; `null` for a thread with none. */
  readonly project: string | null
  readonly createdAtMillis: number
  readonly updatedAtMillis: number
  readonly archived: boolean
}

/** NOTREcode has no thread with this id: it was deleted (purged), or never existed. */
export class LinkedThreadNotFound extends Schema.TaggedError<LinkedThreadNotFound, { readonly brand: unique symbol }>()('LinkedThreadNotFound', {
  threadId: ThreadId,
  message: Schema.String,
}) {}

/** NOTREcode's threads (or workspaces) could not be read: the plugin is off, or it failed. */
export class ThreadsUnavailable extends Schema.TaggedError<ThreadsUnavailable, { readonly brand: unique symbol }>()('ThreadsUnavailable', {
  message: Schema.String,
}) {}

/** NOTREcode's threads, as the caller (an operation) or the plugin itself (the sweep) may read them. */
export interface ThreadDirectoryShape {
  /** One thread, archived or not. */
  readonly getThread: (threadId: ThreadId) => Effect.Effect<ThreadSummary, LinkedThreadNotFound | ThreadsUnavailable>
  /** This installation's unarchived threads, most recently updated first, up to 1000. */
  readonly listUnarchivedThreads: Effect.Effect<ReadonlyArray<ThreadSummary>, ThreadsUnavailable>
  /** The bookmark of the thread's workspace; none when the thread has no workspace, or a workspace with no (or several) bookmarks. */
  readonly workspaceBranch: (threadId: ThreadId) => Effect.Effect<Option.Option<string>, ThreadsUnavailable>
}

/** The thread directory, provided per operation call from the caller's kernel, and built once for the sweep from the plugin's own. */
export class ThreadDirectory extends Context.Service<ThreadDirectory, ThreadDirectoryShape>()('pr-cockpit/server/threads/ThreadDirectory') {}

/** What PR Cockpit reads of a `Thread` (plugins/threads/src/contracts.ts has more fields). */
const ThreadAnswer = Schema.Struct({
  id: ThreadId,
  title: Schema.String,
  project: Schema.NullOr(Schema.String),
  createdAt: Schema.Int,
  updatedAt: Schema.Int,
  archivedAt: Schema.NullOr(Schema.Int),
})
const ThreadsPageAnswer = Schema.Struct({ threads: Schema.Array(ThreadAnswer), next: Schema.NullOr(Schema.String) })
/** What PR Cockpit reads of `workspaces.changes` (plugins/workspace-jj/src/contracts.ts). */
const WorkspaceChangesAnswer = Schema.Struct({ branch: Schema.NullOr(Schema.String) })
/** The tag of an operation's own error, as `OperationFailed` carries it encoded. */
const OperationErrorTag = Schema.Struct({ _tag: Schema.String })

const decodeThread = Schema.decodeUnknownEffect(ThreadAnswer)
const decodeThreadsPage = Schema.decodeUnknownEffect(ThreadsPageAnswer)
const decodeWorkspaceChanges = Schema.decodeUnknownEffect(WorkspaceChangesAnswer)
const decodeOperationErrorTag = Schema.decodeUnknownOption(OperationErrorTag)

/** At most this many threads per `threads.list` page (the operation's own maximum), and this many pages. */
const THREADS_PAGE_SIZE = 200
const THREADS_PAGE_LIMIT = 5

const summaryOf = (thread: typeof ThreadAnswer.Type): ThreadSummary => ({
  id: thread.id,
  title: thread.title,
  project: thread.project,
  createdAtMillis: thread.createdAt,
  updatedAtMillis: thread.updatedAt,
  archived: thread.archivedAt !== null,
})

/** Whether a kernel failure is the operation's own error with this tag (`ThreadNotFound`, `WorkspaceNotFound`). */
const failedWith = (error: WireError, tag: string): boolean =>
  error._tag === 'OperationFailed' && Option.exists(decodeOperationErrorTag(error.error), operationError => operationError._tag === tag)

const unavailable = (what: string) => (error: WireError | Schema.SchemaError) =>
  new ThreadsUnavailable({
    message: `NOTREcode ${what} unreadable: ${error._tag === 'SchemaError' ? `unexpected answer: ${error.message}` : `${error._tag}: ${error.message}`}`,
  })

/** The thread directory behind a kernel's `invokeEncoded`: the caller's kernel for an operation, the plugin's own (`KernelHandle`) for the sweep. */
export const makeKernelThreadDirectory = (kernel: Pick<KernelShape, 'invokeEncoded'>): ThreadDirectoryShape => {
  const getThread = (threadId: ThreadId) =>
    kernel.invokeEncoded('threads.get', { thread: threadId }).pipe(
      Effect.catchIf(
        error => failedWith(error, 'ThreadNotFound'),
        () => Effect.fail(new LinkedThreadNotFound({ threadId, message: `NOTREcode has no thread ${threadId}` })),
      ),
      Effect.flatMap(decodeThread),
      Effect.map(summaryOf),
      Effect.mapError(error => (error._tag === 'LinkedThreadNotFound' ? error : unavailable('threads')(error))),
      Effect.withSpan('ThreadDirectory.getThread'),
    )

  const listUnarchivedThreads = Effect.gen(function* () {
    const threads: Array<ThreadSummary> = []
    let cursor: string | null = null
    for (let page = 0; page < THREADS_PAGE_LIMIT; page += 1) {
      const answer: Schema.Json = yield* kernel.invokeEncoded('threads.list', {
        includeArchived: false,
        localOnly: true,
        limit: THREADS_PAGE_SIZE,
        ...(cursor === null ? null : { cursor }),
      })
      const read: typeof ThreadsPageAnswer.Type = yield* decodeThreadsPage(answer)
      threads.push(...read.threads.map(summaryOf))
      if (read.next === null) {
        break
      }
      cursor = read.next
    }
    return threads
  }).pipe(Effect.mapError(unavailable('threads')), Effect.withSpan('ThreadDirectory.listUnarchivedThreads'))

  const workspaceBranch = (threadId: ThreadId) =>
    kernel.invokeEncoded('workspaces.changes', { thread: threadId }).pipe(
      Effect.flatMap(decodeWorkspaceChanges),
      Effect.map(changes => Option.fromNullishOr(changes.branch)),
      Effect.catchIf(
        error => error._tag !== 'SchemaError' && failedWith(error, 'WorkspaceNotFound'),
        () => Effect.succeed(Option.none<string>()),
      ),
      Effect.mapError(unavailable('workspaces')),
      Effect.withSpan('ThreadDirectory.workspaceBranch'),
    )

  return ThreadDirectory.of({ getThread, listUnarchivedThreads, workspaceBranch })
}
