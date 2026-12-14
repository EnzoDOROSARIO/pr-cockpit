import { Effect, Option } from 'effect'
import type { ForgeRateLimit } from '../domain/forge-rate-limit.ts'
import { ForgeHost } from '../domain/forge-repository.ts'
import { GitHubRequestFailed } from '../server/github/github-port.ts'
import type { GitHubGraphqlError, GitHubGraphqlVariables, GitHubPort, GitHubPortError } from '../server/github/github-port.ts'

export interface ReplayedGraphqlCall {
  readonly operationName: string
  readonly variables: GitHubGraphqlVariables
}

export type GraphqlReplay =
  | { readonly _tag: 'Answer'; readonly data: unknown; readonly errors?: ReadonlyArray<GitHubGraphqlError>; readonly rateLimit?: ForgeRateLimit }
  | { readonly _tag: 'Failure'; readonly error: GitHubPortError }

export interface ReplayingGitHubPort {
  readonly port: GitHubPort
  readonly graphqlCalls: () => ReadonlyArray<ReplayedGraphqlCall>
  readonly viewerLookups: () => number
}

const operationNameOf = (query: string): string => /^\s*(?:query|mutation)\s+(?<name>\w+)/u.exec(query)?.groups?.name ?? 'anonymous'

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
