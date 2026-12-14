import type { PullRequestListPage } from '../queries/list-pull-requests.ts'
import { pullRequestListArgsKey } from './pull-request-list-params.ts'
import type { ListPullRequestsArgs } from './pull-request-list-params.ts'

/**
 * The first page of the list the panel last read for each set of args, kept across the remount
 * `IslandEvents.ParamsChanged` causes: the layout mounts the panel's body again on its new params, and nothing else
 * outlives that remount (the island's module does, for the page's life). The new body draws what is kept at once, and
 * reads again when it is 10 seconds old; with nothing kept for its args, it shows the last list read, quieter, while
 * its own loads. There is one memo since the panel kind is single-instance (`multiple: false`).
 */

/** How many sets of args the memo keeps: each search typed is one, and the oldest goes first. */
const KEPT_ARGS = 20

const firstPages = new Map<string, PullRequestListPage>()
let latest: { readonly args: ListPullRequestsArgs; readonly page: PullRequestListPage } | null = null

/** Keeps the first page just read for `args`. */
export const keepPullRequestListPage = (args: ListPullRequestsArgs, page: PullRequestListPage): void => {
  const key = pullRequestListArgsKey(args)
  firstPages.delete(key)
  firstPages.set(key, page)
  if (firstPages.size > KEPT_ARGS) {
    const oldest = firstPages.keys().next()
    if (oldest.done !== true) {
      firstPages.delete(oldest.value)
    }
  }
  latest = { args, page }
}

/** The first page kept for `args`, else the last one read for any args (shown quieter), else `null`. */
export const recallPullRequestListPage = (args: ListPullRequestsArgs): { readonly args: ListPullRequestsArgs; readonly page: PullRequestListPage } | null => {
  const page = firstPages.get(pullRequestListArgsKey(args))
  return page === undefined ? latest : { args, page }
}
