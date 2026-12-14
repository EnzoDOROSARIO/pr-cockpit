import { Effect, Layer } from 'effect'
import { ChildProcessSpawner } from 'effect/process'
import { ForgeHost } from '../domain/forge-repository.ts'
import { layerForgeRateLimits } from './forge/forge-rate-limits.ts'
import { ForgeRegistry, makeForgeRegistry } from './forge/forge-registry.ts'
import { readGhAuthToken } from './github/gh-auth-token.ts'
import { makeGitHubHttpPort } from './github/github-http-port.ts'
import { makeGitHubStrategy } from './github/github-strategy.ts'
import { layerPullRequestActions } from './pull-requests/pull-request-actions.ts'
import { layerPullRequestDetails } from './pull-requests/pull-request-details.ts'
import { layerPullRequestList } from './pull-requests/pull-request-list.ts'
import { layerRefetchSignals } from './pull-requests/refetch-signals.ts'
import { layerGitRepositories } from './repositories/repositories.ts'
import { layerThreadLinkSweep } from './thread-links/thread-link-sweep.ts'
import { layerThreadPullRequestBadges } from './thread-links/thread-pull-request-badges.ts'
import { layerSqlThreadPullRequestLinkStore } from './thread-links/thread-pull-request-link-store.ts'
import { layerThreadPullRequests } from './thread-links/thread-pull-requests.ts'

/**
 * The server's composition root: which forges PR Cockpit reads and how the services are wired. Built once per plugin
 * generation, in the generation's scope, by plugin/pr-cockpit.plugin.ts; NOTREcode provides the `ChildProcessSpawner`
 * and the `SqlClient`, and the plugin entry the `ThreadDirectory` the sweep reads threads with.
 */

/** github.com through the GitHub strategy, signed in with the viewer's `gh` login. Other hosts are reported unsupported. */
const layerForgeRegistry = Layer.effect(
  ForgeRegistry,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const host = ForgeHost.make('github.com')
    const port = yield* makeGitHubHttpPort({
      host,
      // The global `fetch`: NOTREcode lends a plugin no HTTP client module.
      fetch: (input, init) => globalThis.fetch(input, init),
      readToken: readGhAuthToken(spawner, host),
    })
    return makeForgeRegistry([yield* makeGitHubStrategy(port)])
  }),
)

/**
 * The thread links: the thread operations and the sweep, over the badge feed and the link store (on the `SqlClient`,
 * migrated when it is built).
 */
export const layerThreadLinks = Layer.mergeAll(layerThreadPullRequests, layerThreadLinkSweep).pipe(
  Layer.provideMerge(layerThreadPullRequestBadges),
  Layer.provideMerge(layerSqlThreadPullRequestLinkStore),
)

/**
 * Every server service PR Cockpit's operations use: the pull request actions (over everything below them), the thread
 * links, the pull request details, the PR list (which the details keep consistent), the forges and their rate limits,
 * the repositories and the refetch signals.
 */
export const layerPrCockpitServer = layerPullRequestActions.pipe(
  Layer.provideMerge(layerThreadLinks),
  Layer.provideMerge(layerPullRequestDetails),
  Layer.provideMerge(layerPullRequestList),
  Layer.provideMerge(Layer.mergeAll(layerGitRepositories, layerForgeRegistry, layerRefetchSignals, layerForgeRateLimits)),
)
