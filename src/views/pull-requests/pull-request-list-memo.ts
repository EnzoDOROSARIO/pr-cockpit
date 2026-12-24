import { pullRequestListPagesAfter } from '../queries/list-pull-requests.ts'
import type { PullRequestListPage } from '../queries/list-pull-requests.ts'
import { pullRequestListArgsKey } from './pull-request-list-params.ts'
import type { ListPullRequestsArgs } from './pull-request-list-params.ts'

/** The layout mounts the panel's body again on new params (`IslandEvents.ParamsChanged`); only the island's module outlives that. */

const KEPT_ARGS = 20

const firstPages = new Map<string, PullRequestListPage>()
let latest: { readonly args: ListPullRequestsArgs; readonly page: PullRequestListPage } | null = null

export const keepPullRequestListPage = (args: ListPullRequestsArgs, page: PullRequestListPage): void => {
  const key = pullRequestListArgsKey(args)
  const kept = firstPages.get(key) ?? (latest !== null && pullRequestListArgsKey(latest.args) === key ? latest.page : null)
  const stored = kept === null ? page : (pullRequestListPagesAfter([kept], page).at(0) ?? page)
  firstPages.delete(key)
  firstPages.set(key, stored)
  if (firstPages.size > KEPT_ARGS) {
    const oldest = firstPages.keys().next()
    if (oldest.done !== true) {
      firstPages.delete(oldest.value)
    }
  }
  latest = { args, page: stored }
}

export const recallPullRequestListPage = (args: ListPullRequestsArgs): { readonly args: ListPullRequestsArgs; readonly page: PullRequestListPage } | null => {
  const page = firstPages.get(pullRequestListArgsKey(args))
  return page === undefined ? latest : { args, page }
}
