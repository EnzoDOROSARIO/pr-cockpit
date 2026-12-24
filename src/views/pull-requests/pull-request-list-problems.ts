import type { PullRequestListProblem } from '../../contracts/pull-request-list-contract.ts'
import type { ForgeHost } from '../../domain/forge-repository.ts'
import { repositorySlug } from '../../domain/forge-repository.ts'

export interface UnreadForge {
  readonly host: ForgeHost
  readonly forgeName: string
}

export const unreadForgeOf = (problem: PullRequestListProblem): ReadonlyArray<UnreadForge> => {
  switch (problem._tag) {
    case 'SignInRequired':
    case 'ForgeRequestFailed':
    case 'RateLimited':
      return [{ host: problem.host, forgeName: problem.forgeName }]
    case 'UnsupportedHost':
    case 'RepositoryUnreadable':
    case 'RepositoryNotFound':
      return []
  }
}

export const unreadForgesOf = (problems: ReadonlyArray<PullRequestListProblem>): ReadonlyArray<UnreadForge> => {
  const byHost = new Map<string, UnreadForge>()
  for (const problem of problems) {
    for (const forge of unreadForgeOf(problem)) {
      if (!byHost.has(forge.host)) {
        byHost.set(forge.host, forge)
      }
    }
  }
  return [...byHost.values()]
}

export interface PullRequestListProblemLine {
  readonly subject: string
  readonly text: string
  readonly hint: string | null
}

const MINUTE_MILLIS = 60_000

const untilReset = (resetAtMillis: number, nowMillis: number): string => {
  const minutes = Math.ceil((resetAtMillis - nowMillis) / MINUTE_MILLIS)
  return minutes <= 0 ? 'now' : `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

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
