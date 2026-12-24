import { Effect, Option } from 'effect'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ThreadPullRequests } from '../thread-links/thread-pull-requests.ts'
import { PullRequestDetails } from './pull-request-details.ts'
import { PullRequestList } from './pull-request-list.ts'

/** Forgets every shared answer about a pull request PR Cockpit wrote to, and tells the open views to read it again. */
export const makePullRequestWriteAnnouncement = Effect.gen(function* () {
  const details = yield* PullRequestDetails
  const pullRequestList = yield* PullRequestList
  const threadPullRequests = yield* ThreadPullRequests

  return Effect.fnUntraced(function* (pullRequest: PullRequestTarget) {
    yield* pullRequestList.forgetAnswers
    yield* details.invalidate(Option.some(pullRequest))
    yield* threadPullRequests.refreshLinkedSnapshots(pullRequest).pipe(
      Effect.tapError(error => Effect.logWarning('PR Cockpit pull request write: thread link snapshots not read again', error.message)),
      Effect.ignore,
    )
  })
})
