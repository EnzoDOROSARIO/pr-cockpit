import { Schema } from 'effect'
import type { Effect, Option } from 'effect'
import type { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import { ForgeHost } from '../../domain/forge-repository.ts'

/**
 * The GitHub port: the only way the GitHub strategy reaches the network. It runs a GraphQL query, runs a REST call and
 * reads the viewer's login, signed in as the viewer. The real adapter (`makeGitHubHttpPort`) calls GitHub's API with the
 * token of the viewer's `gh` login; tests replay recorded answers instead (`makeReplayingGitHubPort`).
 */

/** No usable GitHub credential: `gh` is not installed (`cli-missing`), or no account is signed in to the host (`signed-out`). */
export class GitHubAuthUnavailable extends Schema.TaggedError<GitHubAuthUnavailable, { readonly brand: unique symbol }>()('GitHubAuthUnavailable', {
  host: ForgeHost,
  reason: Schema.Literals(['cli-missing', 'signed-out']),
  message: Schema.String,
}) {}

/** A call to GitHub failed: the network, a non-success HTTP status (`status`), or a body that is not JSON. */
export class GitHubRequestFailed extends Schema.TaggedError<GitHubRequestFailed, { readonly brand: unique symbol }>()('GitHubRequestFailed', {
  host: ForgeHost,
  status: Schema.NullOr(Schema.Int),
  message: Schema.String,
}) {}

/** Every failure of a GitHub port call. */
export type GitHubPortError = GitHubAuthUnavailable | GitHubRequestFailed

/** One entry of a GraphQL answer's `errors`: GitHub answers 200 and lists what failed here. */
export interface GitHubGraphqlError {
  readonly message: string
  readonly type: string | undefined
}

/** A GraphQL answer: its `data` (not yet decoded, `null` when the whole query failed) and its `errors`. */
export interface GitHubGraphqlResponse {
  readonly data: unknown
  readonly errors: ReadonlyArray<GitHubGraphqlError>
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

/** A REST call: method, path under the API root (`/repos/o/r/pulls/1/merge`) and an optional JSON body. */
export interface GitHubRestRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly path: string
  readonly body?: unknown
}

/** A successful REST answer: its status and JSON body (not yet decoded; `null` for an empty body). */
export interface GitHubRestResponse {
  readonly status: number
  readonly body: unknown
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

/** The variables of a GraphQL query: the scalars this plugin's queries take. */
export type GitHubGraphqlVariables = Readonly<Record<string, string | number | boolean | null>>

/** GitHub on one host, as the signed-in viewer. */
export interface GitHubPort {
  readonly host: ForgeHost
  readonly graphql: (query: string, variables: GitHubGraphqlVariables) => Effect.Effect<GitHubGraphqlResponse, GitHubPortError>
  readonly rest: (request: GitHubRestRequest) => Effect.Effect<GitHubRestResponse, GitHubPortError>
  readonly viewerLogin: Effect.Effect<string, GitHubPortError>
}
