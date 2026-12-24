import { Schema } from 'effect'
import type { Effect, Option } from 'effect'
import type { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import { ForgeHost } from '../../domain/forge-repository.ts'

export class GitHubAuthUnavailable extends Schema.TaggedError<GitHubAuthUnavailable, { readonly brand: unique symbol }>()('GitHubAuthUnavailable', {
  host: ForgeHost,
  reason: Schema.Literals(['cli-missing', 'signed-out']),
  message: Schema.String,
}) {}

export class GitHubRequestFailed extends Schema.TaggedError<GitHubRequestFailed, { readonly brand: unique symbol }>()('GitHubRequestFailed', {
  host: ForgeHost,
  status: Schema.NullOr(Schema.Int),
  message: Schema.String,
  /** GitHub's own words for refusing the request, when its answer holds them. */
  refusal: Schema.optionalKey(Schema.String),
}) {}

export type GitHubPortError = GitHubAuthUnavailable | GitHubRequestFailed

/** One entry of a GraphQL answer's `errors`: GitHub answers 200 and lists what failed here. */
export interface GitHubGraphqlError {
  readonly message: string
  readonly type: string | undefined
}

export interface GitHubGraphqlResponse {
  readonly data: unknown
  readonly errors: ReadonlyArray<GitHubGraphqlError>
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

export interface GitHubRestRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly path: string
  readonly body?: unknown
}

export interface GitHubRestResponse {
  readonly status: number
  readonly body: unknown
  readonly rateLimit: Option.Option<ForgeRateLimit>
}

export type GitHubGraphqlVariable = string | number | boolean | null | ReadonlyArray<GitHubGraphqlVariable> | { readonly [name: string]: GitHubGraphqlVariable }

export type GitHubGraphqlVariables = Readonly<Record<string, GitHubGraphqlVariable>>

export interface GitHubPort {
  readonly host: ForgeHost
  readonly graphql: (query: string, variables: GitHubGraphqlVariables) => Effect.Effect<GitHubGraphqlResponse, GitHubPortError>
  readonly rest: (request: GitHubRestRequest) => Effect.Effect<GitHubRestResponse, GitHubPortError>
  readonly viewerLogin: Effect.Effect<string, GitHubPortError>
}
