import { serveUiFolder } from '@notrecode/docklayout/serve-ui'
import { contribute, contributeEach, definePlugin, Kernel, KernelHandle, whenLoaded } from '@notrecode/kernel'
import { exposeTools } from '@notrecode/mcp'
import { contributeUi } from '@notrecode/runtime-contracts/ui'
import { Context, Effect, Layer, Option, Schema } from 'effect'
import { prCockpitForgesList } from './contracts/forges-list-contract.ts'
import { prCockpitOperations } from './contracts/pr-cockpit-operations.ts'
import {
  OPEN_PULL_REQUESTS_IN_MAIN,
  PULL_REQUEST_PANEL_INSTANCE_KEY,
  PULL_REQUEST_PANEL_KIND,
  PULL_REQUEST_PANEL_NEEDS,
  PULL_REQUEST_PANEL_PARAMS,
  PULL_REQUESTS_PANEL_KIND,
  PULL_REQUESTS_RAIL_BUTTON,
  PULL_REQUESTS_PANEL_PARAMS,
  THREAD_PULL_REQUEST_BADGE_SLOT_ITEM,
  THREAD_PULL_REQUESTS_PANEL_INSTANCE_KEY,
  THREAD_PULL_REQUESTS_PANEL_KIND,
  THREAD_PULL_REQUESTS_PANEL_PARAMS,
} from './contracts/pr-cockpit-panels.ts'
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
 * PR Cockpit, as NOTREcode loads it.
 *
 * - The PR operations (`prCockpit.*`, plugin/contracts/): the PR list across every project's repositories, the
 *   review-request count, one pull request's detail and checks, the forges and their sign-in state, the refresh and its
 *   refetch signals, and the actions a person runs from a view (mark ready, merge pinned to the head they saw). Their
 *   server (plugin/server/) reads and writes GitHub with the token of the viewer's `gh` login. They are for PR
 *   Cockpit's own views only, never agent tools (`View` exposures): an agent cannot merge through PR Cockpit.
 * - The Pull requests panel kind (`pr-cockpit.pull-requests`), whose body is the prebuilt Effect UI island in
 *   `ui/pull-request-list.js` (built from `src/ui/pull-requests/pull-request-list-panel.ts` by `node --run build`), with
 *   its YumCSS atoms in `ui/pull-request-list.css`: one instance, filling the main area's pane, opened by a button in the
 *   left rail (and the palette), its pill counting the open pull requests awaiting the viewer's review, its filters, sort
 *   and search kept as its params.
 * - The Pull request panel kind (`pr-cockpit.pull-request`), the island in `ui/pull-request-detail.js` (built from
 *   `src/ui/pull-request-detail/pull-request-detail-panel.ts`): one pull request in full, one tab per pull request,
 *   opened beside the view that asked for it.
 * - Thread links (`prCockpit.threads.*`): the pull requests linked to each NOTREcode thread, kept in NOTREcode's SQLite
 *   database (`pr_cockpit_thread_pull_requests`), found from thread branches and kept fresh by a sweep that runs while a
 *   page follows the badge feed; the Linked pull requests panel (`pr-cockpit.thread-pull-requests`, a launcher icon in
 *   every thread header, `ui/thread-pull-requests.js`) and the thread list's row badge (`ui/thread-pull-request-badge.js`).
 *   A thread's links survive its archiving and go with its deletion (`threads.purge`, observed; reconciled on start).
 *
 * `serveUiFolder` answers `ui.module` for this plugin's `ui/` folder, so the web app needs no change.
 *
 * Only NOTREcode's own modules and files under plugin/ are imported here: the installation provides those modules (and
 * `effect`) at load time.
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
      whenLoaded(
        exposeTools({
          name: 'pr-cockpit',
          entries: [
            { _tag: 'View', operation: prCockpitPullRequestsList.id, reason: 'The PR Cockpit list view reads it; agents have their own forge tools.' },
            { _tag: 'View', operation: prCockpitReviewRequestCount.id, reason: 'The PR Cockpit badge reads it.' },
            {
              _tag: 'View',
              operation: prCockpitPullRequestsDetail.id,
              reason: 'The PR Cockpit Pull request panel reads it; agents have their own forge tools.',
            },
            { _tag: 'View', operation: prCockpitPullRequestsChecks.id, reason: 'The PR Cockpit Pull request panel lists the checks it reads.' },
            {
              _tag: 'View',
              operation: prCockpitPullRequestsRunAction.id,
              reason: 'The PR Cockpit Ready for review and Merge buttons, pressed by a person; never an agent tool, so no agent merges through it.',
            },
            {
              _tag: 'View',
              operation: prCockpitPullRequestsLinkedThreads.id,
              reason: 'The PR Cockpit Pull request panel names the thread its Fix checks and Resolve conflicts hand over to.',
            },
            { _tag: 'View', operation: prCockpitForgesList.id, reason: 'PR Cockpit views gate their controls and their sign-in state on it.' },
            { _tag: 'View', operation: prCockpitPullRequestsInvalidate.id, reason: 'The PR Cockpit refresh buttons.' },
            { _tag: 'View', operation: prCockpitPullRequestsRefetchSignals.id, reason: 'Open PR Cockpit views follow it to read the list again.' },
            { _tag: 'View', operation: prCockpitThreadsPullRequests.id, reason: 'The PR Cockpit Linked pull requests panel lists a thread’s links.' },
            { _tag: 'View', operation: prCockpitThreadsLinkPullRequest.id, reason: 'The PR Cockpit Linked pull requests panel’s Link pull request dialog.' },
            { _tag: 'View', operation: prCockpitThreadsUnlinkPullRequest.id, reason: 'The PR Cockpit Linked pull requests panel’s Unlink from thread.' },
            {
              _tag: 'View',
              operation: prCockpitThreadsPullRequestBadges.id,
              reason: 'The PR Cockpit row badges, thread header and thread panel follow it; agents have their own forge tools.',
            },
          ],
        }),
      ),
      yield* serveUiFolder({ plugin: 'pr-cockpit', root: import.meta.dirname }),
      contributeUi({
        plugin: 'pr-cockpit',
        entries: [
          {
            _tag: 'PanelKind',
            plugin: 'pr-cockpit',
            id: PULL_REQUESTS_PANEL_KIND,
            title: 'Pull requests',
            description: 'Pull requests in your projects’ repositories, by merge readiness, with filters and search.',
            icon: 'pullRequest',
            multiple: false,
            // No `rail: true`: a rail tab shows its panel in the left sidebar, where a list with a toolbar of filters is
            // cramped 240 px wide. The rail button below opens it in the main area instead, and so does the palette. A
            // rail tab placed while the kind asked for one stays in the layout; the panel moves itself out of a sidebar
            // as it mounts there (src/ui/pull-requests/locate-panel.ts).
            opensIn: 'main',
            // It fills the pane, rows stretching to its width, rather than a centred column.
            pageColumn: false,
            params: PULL_REQUESTS_PANEL_PARAMS,
            paletteLabel: 'Open pull requests',
            keywords: 'pr prs code review merge checks github forge',
            // Its pill: open pull requests awaiting the viewer's review, read again on each refetch signal (the refresh button).
            badge: { operation: prCockpitReviewRequestCount.id, field: 'count', watch: prCockpitPullRequestsRefetchSignals.id },
            source: { _tag: 'Island', module: 'pr-cockpit/ui/pull-request-list', path: 'ui/pull-request-list.js', style: 'ui/pull-request-list.css' },
          },
          {
            // The left rail's Pull requests button: the page draws it as its own rail button and a press opens the panel
            // in the main area, focusing it when it is open there and moving it there from a sidebar (`page.panel.open`
            // with `to: 'main'`, which also wins over a sidebar the page remembers for the kind on this device). The page
            // puts the kind's pill (`badge`) on a launcher that opens a panel kind, so it keeps the review-request count.
            _tag: 'SlotItem',
            plugin: 'pr-cockpit',
            slot: 'shell.rail-foot',
            id: PULL_REQUESTS_RAIL_BUTTON,
            title: 'Pull requests',
            icon: 'pullRequest',
            // Board 100, Install 200, Notifications 300: right under the board, above the page's own buttons.
            rank: 150,
            source: { _tag: 'Command', command: 'page.panel.open', input: { ...OPEN_PULL_REQUESTS_IN_MAIN } },
          },
          {
            _tag: 'PanelKind',
            plugin: 'pr-cockpit',
            id: PULL_REQUEST_PANEL_KIND,
            title: 'Pull request',
            description: 'One pull request: its description, reviewers, labels, checks and what it needs next.',
            icon: 'pullRequest',
            multiple: true,
            params: PULL_REQUEST_PANEL_PARAMS,
            // One param tells two of these panels apart, so it holds the whole `host/owner/name#number`.
            instanceKey: PULL_REQUEST_PANEL_INSTANCE_KEY,
            // It opens from a row or a link naming the pull request, never bare from the palette or the launcher.
            needs: PULL_REQUEST_PANEL_NEEDS,
            opensIn: 'beside',
            keywords: 'pr code review merge checks github forge detail',
            source: { _tag: 'Island', module: 'pr-cockpit/ui/pull-request-detail', path: 'ui/pull-request-detail.js', style: 'ui/pull-request-detail.css' },
          },
          {
            _tag: 'PanelKind',
            plugin: 'pr-cockpit',
            id: THREAD_PULL_REQUESTS_PANEL_KIND,
            title: 'Linked pull requests',
            description: 'The pull requests linked to a thread: found from its branch or linked by you, with where each stands.',
            icon: 'pullRequest',
            multiple: true,
            params: THREAD_PULL_REQUESTS_PANEL_PARAMS,
            instanceKey: THREAD_PULL_REQUESTS_PANEL_INSTANCE_KEY,
            // An icon at the end of every thread header opens it on that thread, beside the thread.
            threadLauncher: true,
            opensIn: 'beside',
            keywords: 'pr pull request thread branch link linked github forge',
            source: {
              _tag: 'Island',
              module: 'pr-cockpit/ui/thread-pull-requests',
              path: 'ui/thread-pull-requests.js',
              style: 'ui/thread-pull-requests.css',
            },
          },
          {
            _tag: 'SlotItem',
            plugin: 'pr-cockpit',
            slot: 'thread.row.badges',
            id: THREAD_PULL_REQUEST_BADGE_SLOT_ITEM,
            title: 'Linked pull request',
            // Drawn only while PR Cockpit serves the feed every row follows.
            requires: [prCockpitThreadsPullRequestBadges.id],
            source: {
              _tag: 'Island',
              module: 'pr-cockpit/ui/thread-pull-request-badge',
              path: 'ui/thread-pull-request-badge.js',
              style: 'ui/thread-pull-request-badge.css',
            },
          },
        ],
      }),
    ]
  }),
})
