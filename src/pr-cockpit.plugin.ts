import { contribute, contributeEach } from '@notrecode/kernel/contribution'
import { Kernel, KernelHandle } from '@notrecode/kernel/kernel-service'
import { definePlugin } from '@notrecode/kernel/plugin'
import { whenLoaded } from '@notrecode/kernel/when-loaded'
import { exposeTools } from '@notrecode/runtime-contracts/exposure'
import { contributeUi } from '@notrecode/runtime-contracts/ui'
import { serveUiFolder } from '@notrecode/runtime-contracts/ui-host'
import { Context, Effect, Layer, Option, Schema } from 'effect'
import { prCockpitForgesList } from './contracts/forges-list-contract.ts'
import { prCockpitOperations } from './contracts/pr-cockpit-operations.ts'
import { prCockpitPullRequestsRunAction } from './contracts/pull-request-action-contract.ts'
import { prCockpitPullRequestsChecks } from './contracts/pull-request-checks-contract.ts'
import { prCockpitPullRequestsDetail } from './contracts/pull-request-detail-contract.ts'
import { prCockpitPullRequestsLinkedThreads } from './contracts/pull-request-linked-threads-contract.ts'
import { prCockpitPullRequestsList } from './contracts/pull-request-list-contract.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from './contracts/pull-request-refresh-contracts.ts'
import { prCockpitReviewRequestCount } from './contracts/review-request-count-contract.ts'
import {
  prCockpitThreadsLinkPullRequest,
  prCockpitThreadsPullRequestBadges,
  prCockpitThreadsPullRequests,
  prCockpitThreadsUnlinkPullRequest,
} from './contracts/thread-pull-requests-contracts.ts'
import { ThreadId } from './domain/thread-pull-request-link.ts'
import { ForgeRegistry } from './server/forge/forge-registry.ts'
import { listForgeSummaries } from './server/forge/forge-summaries.ts'
import { layerPrCockpitServer } from './server/pr-cockpit-server.ts'
import { makeKernelProjectDirectory, ProjectDirectory } from './server/projects/project-directory.ts'
import { PullRequestActions } from './server/pull-requests/pull-request-actions.ts'
import { PullRequestDetails } from './server/pull-requests/pull-request-details.ts'
import { PullRequestList } from './server/pull-requests/pull-request-list.ts'
import { RefetchSignals } from './server/pull-requests/refetch-signals.ts'
import { ThreadLinkSweep } from './server/thread-links/thread-link-sweep.ts'
import { ThreadPullRequests } from './server/thread-links/thread-pull-requests.ts'
import { makeKernelThreadDirectory, ThreadDirectory } from './server/threads/thread-directory.ts'
import { prCockpitViewExposures } from './exposures.ts'
import { prCockpitUiContributions } from './ui-metadata.ts'

/** Runs a read with NOTREcode's project list as the calling kernel answers it, so `projects.list` keeps the caller's rights. */
const withCallerProjects = <A, E>(read: Effect.Effect<A, E, ProjectDirectory>): Effect.Effect<A, E, Kernel> =>
  Effect.gen(function* () {
    const kernel = yield* Kernel
    return yield* Effect.provideService(read, ProjectDirectory, makeKernelProjectDirectory(kernel))
  })

/** Runs a read with NOTREcode's threads as the calling kernel answers them, so `threads.get` keeps the caller's rights. */
const withCallerThreads = <A, E>(read: Effect.Effect<A, E, ThreadDirectory>): Effect.Effect<A, E, Kernel> =>
  Effect.gen(function* () {
    const kernel = yield* Kernel
    return yield* Effect.provideService(read, ThreadDirectory, makeKernelThreadDirectory(kernel))
  })

/** What PR Cockpit reads of a `threads.purge` answer: the threads it deleted (plugins/threads/src/contracts.ts). */
const decodePurgedThreads = Schema.decodeUnknownOption(Schema.Struct({ purged: Schema.Array(ThreadId) }))

/**
 * PR Cockpit, as NOTREcode loads it: this file is the wiring, and each part it wires has its own module.
 *
 * - The PR operations (`prCockpit.*`, src/contracts/): the PR list across every project's repositories, the
 *   review-request count, one pull request's detail and checks, the forges and their sign-in state, the refresh and its
 *   refetch signals, and the actions a person runs from a view (mark ready, merge pinned to the head they saw). Their
 *   server (src/server/) reads and writes GitHub with the token of the viewer's `gh` login. They are for PR Cockpit's
 *   own views only, never agent tools (`View` exposures, src/exposures.ts): an agent cannot merge through PR Cockpit.
 * - Thread links (`prCockpit.threads.*`): the pull requests linked to each NOTREcode thread, kept in NOTREcode's SQLite
 *   database (`pr_cockpit_thread_pull_requests`), found from thread branches and kept fresh by a sweep that runs while a
 *   page follows the badge feed. A thread's links survive its archiving and go with its deletion (`threads.purge`,
 *   observed here; reconciled on start).
 * - The UI (src/ui-metadata.ts): the Pull requests, Pull request and Linked pull requests panel kinds, the left rail's
 *   button, the thread header's launcher and the thread list's row badge. Their bodies are prebuilt Effect UI islands
 *   that `node --run build` writes from src/views/ into src/ui/, which `serveUiFolder` answers `ui.module` for, so the
 *   web app needs no change.
 *
 * Only NOTREcode's own modules and files under src/ are imported here: the installation provides those modules (and
 * `effect`) at load time, through the shims it writes into src/node_modules/.
 */
export default definePlugin({
  id: 'pr-cockpit',
  version: '0.1.0',
  operations: prCockpitOperations,
  setup: Effect.gen(function* () {
    // The sweep and the start's reconcile read threads from fibers the setup forks, once the generation is live.
    const kernelHandle = yield* KernelHandle
    const pluginThreads = makeKernelThreadDirectory({
      invokeEncoded: (operationId, input) => Effect.flatMap(kernelHandle.ready, kernel => kernel.invokeEncoded(operationId, input)),
    })
    // Built in the generation's scope: a reload builds fresh caches, signals and sweep, and closes these with the old generation.
    const services = yield* Layer.build(layerPrCockpitServer.pipe(Layer.provide(Layer.succeed(ThreadDirectory, pluginThreads))))
    const pullRequestList = Context.get(services, PullRequestList)
    const registry = Context.get(services, ForgeRegistry)
    const refetchSignals = Context.get(services, RefetchSignals)
    const pullRequestDetails = Context.get(services, PullRequestDetails)
    const pullRequestActions = Context.get(services, PullRequestActions)
    const threadPullRequests = Context.get(services, ThreadPullRequests)
    const threadLinkSweep = Context.get(services, ThreadLinkSweep)

    // Links of threads deleted while this plugin was not loaded go now: `threads.purge` is observed only while it is.
    yield* threadPullRequests.forgetDeletedThreads.pipe(
      Effect.provideService(ThreadDirectory, pluginThreads),
      Effect.tapError(error => Effect.logWarning('PR Cockpit thread links: deleted threads not reconciled', error.message)),
      Effect.ignore,
      Effect.forkScoped,
    )

    return [
      contribute(prCockpitPullRequestsList).impl({ name: 'pr-cockpit', run: input => withCallerProjects(pullRequestList.list(input)) }),
      contribute(prCockpitReviewRequestCount).impl({ name: 'pr-cockpit', run: () => withCallerProjects(pullRequestList.reviewRequestCount) }),
      contribute(prCockpitPullRequestsDetail).impl({ name: 'pr-cockpit', run: input => pullRequestDetails.detail(input) }),
      contribute(prCockpitPullRequestsChecks).impl({ name: 'pr-cockpit', run: input => pullRequestDetails.checks(input) }),
      contribute(prCockpitPullRequestsRunAction).impl({ name: 'pr-cockpit', run: input => pullRequestActions.run(input) }),
      contribute(prCockpitPullRequestsLinkedThreads).impl({
        name: 'pr-cockpit',
        run: input => withCallerThreads(threadPullRequests.linkedThreads(input)),
      }),
      contribute(prCockpitForgesList).impl({ name: 'pr-cockpit', run: () => listForgeSummaries(registry) }),
      contribute(prCockpitPullRequestsInvalidate).impl({
        name: 'pr-cockpit',
        run: input => pullRequestDetails.invalidate(Option.fromUndefinedOr(input.pullRequest)),
      }),
      contribute(prCockpitPullRequestsRefetchSignals).impl({ name: 'pr-cockpit', run: () => refetchSignals.signals }),
      contribute(prCockpitThreadsPullRequests).impl({ name: 'pr-cockpit', run: input => withCallerThreads(threadPullRequests.list(input.threadId)) }),
      contribute(prCockpitThreadsLinkPullRequest).impl({ name: 'pr-cockpit', run: input => withCallerThreads(threadPullRequests.link(input)) }),
      contribute(prCockpitThreadsUnlinkPullRequest).impl({ name: 'pr-cockpit', run: input => threadPullRequests.unlink(input) }),
      contribute(prCockpitThreadsPullRequestBadges).impl({
        name: 'pr-cockpit',
        // The sweep runs while anyone follows this feed: every row badge of a page shares the one stream (input `{}`).
        run: () => threadLinkSweep.followedBadgeFeed,
      }),
      // A deleted thread's links go with it. `threads.watch` reports archiving, never a deletion, so the purge itself is
      // observed, by operation id: PR Cockpit imports no other plugin's contracts.
      contributeEach({
        select: operation => operation.id === 'threads.purge',
        build: () => ({
          phase: 'observe',
          name: 'pr-cockpit-forget-purged-thread-links',
          tap: event =>
            event._tag !== 'Succeeded'
              ? Effect.void
              : Option.match(decodePurgedThreads(event.output), {
                  onNone: () => Effect.void,
                  onSome: answer =>
                    Effect.forEach(answer.purged, threadPullRequests.forgetThread, { discard: true }).pipe(
                      Effect.tapError(error => Effect.logWarning('PR Cockpit thread links: a purged thread’s links were not forgotten', error.message)),
                      Effect.ignore,
                    ),
                }),
        }),
      }),
      whenLoaded(exposeTools({ name: 'pr-cockpit', entries: prCockpitViewExposures })),
      yield* serveUiFolder({ plugin: 'pr-cockpit', root: import.meta.dirname }),
      contributeUi({ plugin: 'pr-cockpit', entries: prCockpitUiContributions }),
    ]
  }),
})
