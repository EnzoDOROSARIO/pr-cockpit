import { Effect } from 'effect'
import type { Scope } from 'effect'
import {
  prCockpitThreadsLinkPullRequest,
  prCockpitThreadsPullRequestBadges,
  prCockpitThreadsPullRequests,
  prCockpitThreadsUnlinkPullRequest,
} from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import { makeThreadLinksTestServer } from '../../../plugin/testing/thread-links-test-server.ts'
import type { ThreadLinksTestServer, ThreadLinksTestServerOptions } from '../../../plugin/testing/thread-links-test-server.ts'
import { answerOperation, makeFakeKernelClient, streamOperation } from './fake-kernel-client.ts'
import type { FakeKernelClient } from './fake-kernel-client.ts'

/**
 * The thread views' kernel for tests: PR Cockpit's real thread link server (plugin/testing/thread-links-test-server.ts:
 * the link store on in-memory SQLite, the badge feed, the sweep, in-memory forges and threads), answering
 * `prCockpit.threads.pullRequests`, `.linkPullRequest`, `.unlinkPullRequest` and `.pullRequestBadges` as the plugin
 * entry wires them, through a `FakeKernelClient` that sends every value as JSON.
 */
export const makeThreadLinksKernel = (
  options: ThreadLinksTestServerOptions,
): Effect.Effect<{ readonly client: FakeKernelClient; readonly server: ThreadLinksTestServer }, never, Scope.Scope> =>
  Effect.gen(function* () {
    const server = yield* makeThreadLinksTestServer(options)
    const client = makeFakeKernelClient([
      answerOperation(prCockpitThreadsPullRequests, input => server.provideDirectory(server.threadPullRequests.list(input.threadId))),
      answerOperation(prCockpitThreadsLinkPullRequest, input => server.provideDirectory(server.threadPullRequests.link(input))),
      answerOperation(prCockpitThreadsUnlinkPullRequest, input => server.threadPullRequests.unlink(input)),
      streamOperation(prCockpitThreadsPullRequestBadges, () => server.sweep.followedBadgeFeed),
    ])
    return { client, server }
  })
