import { prCockpitForgesList } from './forges-list-contract.ts'
import { prCockpitPullRequestsRunAction } from './pull-request-action-contract.ts'
import { prCockpitPullRequestsChecks } from './pull-request-checks-contract.ts'
import { prCockpitPullRequestsDetail } from './pull-request-detail-contract.ts'
import { prCockpitPullRequestsLinkedThreads } from './pull-request-linked-threads-contract.ts'
import { prCockpitPullRequestsList } from './pull-request-list-contract.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from './pull-request-refresh-contracts.ts'
import { prCockpitReviewRequestCount } from './review-request-count-contract.ts'
import {
  prCockpitThreadsLinkPullRequest,
  prCockpitThreadsPullRequestBadges,
  prCockpitThreadsPullRequests,
  prCockpitThreadsUnlinkPullRequest,
} from './thread-pull-requests-contracts.ts'

/** Every operation PR Cockpit defines, all `prCockpit.*` and all for its own views only (never agent tools). */
export const prCockpitOperations = [
  prCockpitPullRequestsList,
  prCockpitReviewRequestCount,
  prCockpitPullRequestsDetail,
  prCockpitPullRequestsChecks,
  prCockpitForgesList,
  prCockpitPullRequestsInvalidate,
  prCockpitPullRequestsRefetchSignals,
  prCockpitPullRequestsRunAction,
  prCockpitPullRequestsLinkedThreads,
  prCockpitThreadsPullRequests,
  prCockpitThreadsLinkPullRequest,
  prCockpitThreadsUnlinkPullRequest,
  prCockpitThreadsPullRequestBadges,
] as const
