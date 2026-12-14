import { Effect, Option } from 'effect'
import type { ForgeRateLimit } from '../domain/forge-rate-limit.ts'
import { ForgeHost } from '../domain/forge-repository.ts'
import { GitHubRequestFailed } from '../server/github/github-port.ts'
import type { GitHubGraphqlError, GitHubGraphqlVariables, GitHubPort, GitHubPortError } from '../server/github/github-port.ts'

/** A GraphQL call as the test sees it: the operation's name (`PrCockpitPullRequestSearch`) and its variables. */
export interface ReplayedGraphqlCall {
  readonly operationName: string
  readonly variables: GitHubGraphqlVariables
}

/** What GitHub answers to one call: an answer (recorded or handwritten), or a port failure. */
export type GraphqlReplay =
  | { readonly _tag: 'Answer'; readonly data: unknown; readonly errors?: ReadonlyArray<GitHubGraphqlError>; readonly rateLimit?: ForgeRateLimit }
  | { readonly _tag: 'Failure'; readonly error: GitHubPortError }

/** A `GitHubPort` that replays answers and records the calls the strategy made. */
export interface ReplayingGitHubPort {
  readonly port: GitHubPort
  readonly graphqlCalls: () => ReadonlyArray<ReplayedGraphqlCall>
  readonly viewerLookups: () => number
}

const operationNameOf = (query: string): string => /^\s*(?:query|mutation)\s+(?<name>\w+)/u.exec(query)?.groups?.name ?? 'anonymous'

/**
 * A GitHub port for the GitHub strategy's tests: `graphql` answers each call from `answer` instead of the network,
 * `viewerLogin` answers `viewer` (a login, or a failure such as a signed-out `gh`). REST is not replayed yet.
 */
export const makeReplayingGitHubPort = (options: {
  readonly host?: string
  readonly viewer: string | GitHubPortError
  readonly answer: (call: ReplayedGraphqlCall) => GraphqlReplay
}): ReplayingGitHubPort => {
  const host = ForgeHost.make(options.host ?? 'github.com')
  const calls: Array<ReplayedGraphqlCall> = []
  let viewerLookups = 0
  const port: GitHubPort = {
    host,
    graphql: (query, variables) =>
      Effect.suspend(() => {
        const call = { operationName: operationNameOf(query), variables }
        calls.push(call)
        const replay = options.answer(call)
        return replay._tag === 'Failure'
          ? Effect.fail(replay.error)
          : Effect.succeed({ data: replay.data, errors: replay.errors ?? [], rateLimit: Option.fromUndefinedOr(replay.rateLimit) })
      }),
    rest: request =>
      Effect.fail(new GitHubRequestFailed({ host, status: null, message: `Replaying GitHub port has no REST answer for ${request.method} ${request.path}` })),
    viewerLogin: Effect.suspend(() => {
      viewerLookups += 1
      return typeof options.viewer === 'string' ? Effect.succeed(options.viewer) : Effect.fail(options.viewer)
    }),
  }
  return { port, graphqlCalls: () => [...calls], viewerLookups: () => viewerLookups }
}
