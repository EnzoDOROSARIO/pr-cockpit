import type { PullRequestListProblem } from '../../../plugin/contracts/pull-request-list-contract.ts'
import { repositorySlug } from '../../../plugin/domain/forge-repository.ts'

/**
 * The PR list's partial failures (`problems`: an unsupported host, an unreadable repository, a rate limit…) in a
 * person's words, for the banner under the rows: the rest of the list is still there.
 */

/** One problem as the banner lists it: what it is about, what happened, and the command to run when there is one. */
export interface PullRequestListProblemLine {
  /** The repository (`owner/name`), the project or the forge it is about. */
  readonly subject: string
  readonly text: string
  /** What to run, with backticks around commands (`Run \`gh auth login\`.`), or `null`. */
  readonly hint: string | null
}

const MINUTE_MILLIS = 60_000

/** `in 12 minutes`, `in 1 minute`, `now`: how long until a rate limit resets, from when the list was read. */
const untilReset = (resetAtMillis: number, nowMillis: number): string => {
  const minutes = Math.ceil((resetAtMillis - nowMillis) / MINUTE_MILLIS)
  return minutes <= 0 ? 'now' : `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

/** Describes one partial failure; `nowMillis` is when the list was read, which a rate limit's reset is counted from. */
export const describePullRequestListProblem = (problem: PullRequestListProblem, nowMillis: number): PullRequestListProblemLine => {
  switch (problem._tag) {
    case 'UnsupportedHost':
    case 'RepositoryNotFound':
      return { subject: repositorySlug(problem.repository), text: problem.message, hint: null }
    case 'RepositoryUnreadable':
      return { subject: problem.project.name, text: problem.message, hint: null }
    case 'SignInRequired':
      return { subject: problem.forgeName, text: problem.message, hint: problem.hint }
    case 'ForgeRequestFailed':
      return { subject: problem.forgeName, text: problem.message, hint: null }
    case 'RateLimited':
      return {
        subject: problem.forgeName,
        text: `Skipped to save the rest of the rate limit; it resets ${untilReset(problem.resetAt.epochMilliseconds, nowMillis)}`,
        hint: null,
      }
  }
}
