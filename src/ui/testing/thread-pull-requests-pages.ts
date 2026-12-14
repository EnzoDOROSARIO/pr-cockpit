import type { ThreadPullRequestEntry } from '../../../plugin/contracts/thread-pull-requests-contracts.ts'
import { currentPullRequestOf, orderThreadPullRequestLinks } from '../../../plugin/domain/current-pull-request.ts'
import type { ForgeSignIn } from '../../../plugin/domain/forge-sign-in.ts'
import { ThreadId } from '../../../plugin/domain/thread-pull-request-link.ts'
import type { ThreadPullRequestLink } from '../../../plugin/domain/thread-pull-request-link.ts'
import type { ThreadPullRequestsPage } from '../queries/list-thread-pull-requests.ts'
import { PAGE_RECEIVED_AT } from './pull-request-list-pages.ts'

/**
 * Answers for the Linked pull requests panel's stories and scenes, as `ListThreadPullRequests` pages: what a test loads
 * with `s.loaded('links', page)`. Links are ordered and the current one worked out with the domain rules, as the server
 * does; every link is on GitHub. A page arrived at `PAGE_RECEIVED_AT` (2026-12-13 12:00 UTC).
 */

/** A link as the panel lists it, on GitHub with every action and merge method GitHub has. */
export const onGitHub = (link: ThreadPullRequestLink): ThreadPullRequestEntry => ({
  link,
  forge: { forgeName: 'GitHub', capabilities: { actions: ['merge', 'ready', 'close', 'reopen'], mergeMethods: ['merge', 'squash', 'rebase'] } },
})

/** A `Listed` page of thread `thread-1` holding `links` (and the sign-ins a forge needs). */
export const makeListedThreadPage = (links: ReadonlyArray<ThreadPullRequestLink>, signIn: ReadonlyArray<ForgeSignIn> = []): ThreadPullRequestsPage => {
  const current = currentPullRequestOf(links)
  return {
    answer: {
      _tag: 'Listed',
      threadId: ThreadId.make('thread-1'),
      entries: orderThreadPullRequestLinks(links).map(onGitHub),
      current: current === null ? null : { pullRequest: current.link.pullRequest, otherOpenCount: current.otherOpenCount },
      signIn,
    },
    receivedAtMillis: PAGE_RECEIVED_AT,
  }
}

/** A page saying the thread does not exist. */
export const makeThreadNotFoundPage = (): ThreadPullRequestsPage => ({
  answer: { _tag: 'ThreadNotFound', message: 'NOTREcode has no thread thread-1: it may have been deleted.' },
  receivedAtMillis: PAGE_RECEIVED_AT,
})
