import { DateTime, Duration, Effect, Exit, Option, Redacted, Schema } from 'effect'
import { ForgeRateLimit } from '../../domain/forge-rate-limit.ts'
import type { ForgeHost } from '../../domain/forge-repository.ts'
import { GitHubAuthUnavailable, GitHubRequestFailed } from './github-port.ts'
import type { GitHubGraphqlResponse, GitHubGraphqlVariables, GitHubPort, GitHubPortError, GitHubRestRequest, GitHubRestResponse } from './github-port.ts'

/** What the HTTP port needs: the host, a `fetch` (the global one in NOTREcode, a scripted one in tests) and a token source. */
export interface GitHubHttpPortOptions {
  readonly host: ForgeHost
  readonly fetch: typeof globalThis.fetch
  /** Reads the viewer's token (`readGhAuthToken`): once, then again only after GitHub rejects the one held. */
  readonly readToken: Effect.Effect<Redacted.Redacted<string>, GitHubPortError>
}

/** `api.github.com` for github.com; `<host>/api/graphql` and `<host>/api/v3` for a GitHub Enterprise Server host. */
const gitHubApiRootsOf = (host: ForgeHost) =>
  host === 'github.com'
    ? { graphql: 'https://api.github.com/graphql', rest: 'https://api.github.com' }
    : { graphql: `https://${host}/api/graphql`, rest: `https://${host}/api/v3` }

const GitHubGraphqlEnvelope = Schema.Struct({
  data: Schema.optionalKey(Schema.Unknown),
  errors: Schema.optionalKey(Schema.Array(Schema.Struct({ message: Schema.String, type: Schema.optionalKey(Schema.String) }))),
})

const decodeJsonBody = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
const decodeGraphqlEnvelope = Schema.decodeUnknownEffect(GitHubGraphqlEnvelope)
const decodeViewer = Schema.decodeUnknownEffect(Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }))

/** The rate limit GitHub reports in `x-ratelimit-*` headers on every API answer; none when a header is missing. */
const rateLimitFromHeaders = (host: ForgeHost, headers: Headers): Option.Option<ForgeRateLimit> => {
  const limit = Number(headers.get('x-ratelimit-limit') ?? Number.NaN)
  const remaining = Number(headers.get('x-ratelimit-remaining') ?? Number.NaN)
  const resetSeconds = Number(headers.get('x-ratelimit-reset') ?? Number.NaN)
  if (![limit, remaining, resetSeconds].every(Number.isInteger)) {
    return Option.none()
  }
  return Option.some(
    ForgeRateLimit.make({
      host,
      resource: headers.get('x-ratelimit-resource') ?? 'core',
      limit,
      remaining,
      resetAt: DateTime.makeUnsafe(resetSeconds * 1000),
    }),
  )
}

/**
 * The real GitHub port: GitHub's GraphQL and REST APIs over `fetch`, as the viewer. The token is read lazily, held in
 * memory as `Redacted` and unwrapped only into the `Authorization` header; when GitHub answers 401 the port reads it
 * once more (the viewer may have run `gh auth login` again) and retries, and a second 401 means signed out.
 */
export const makeGitHubHttpPort = Effect.fnUntraced(function* (options: GitHubHttpPortOptions) {
  const { host } = options
  const roots = gitHubApiRootsOf(host)
  const [heldToken, forgetToken] = yield* Effect.cachedInvalidateWithTTL(options.readToken, exit => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero))

  const send = (url: string, method: string, body: unknown, token: Redacted.Redacted<string>) =>
    Effect.tryPromise({
      try: signal =>
        options.fetch(url, {
          method,
          signal,
          headers: {
            authorization: `bearer ${Redacted.value(token)}`,
            accept: 'application/vnd.github+json',
            'content-type': 'application/json',
            'user-agent': 'pr-cockpit',
          },
          body: body === undefined ? null : JSON.stringify(body),
        }),
      catch: cause => new GitHubRequestFailed({ host, status: null, message: `GitHub request failed: ${method} ${url}: ${String(cause)}` }),
    })

  /** Sends with the held token; on 401, once with a freshly read one. */
  const sendAsViewer = Effect.fnUntraced(function* (url: string, method: string, body: unknown) {
    const response = yield* send(url, method, body, yield* heldToken)
    if (response.status !== 401) {
      return response
    }
    yield* forgetToken
    const retried = yield* send(url, method, body, yield* heldToken)
    if (retried.status === 401) {
      yield* forgetToken
      return yield* new GitHubAuthUnavailable({ host, reason: 'signed-out', message: `GitHub rejected the gh token for ${host}` })
    }
    return retried
  })

  /** The JSON body of a successful answer (`null` when empty); a non-success status fails with it. */
  const readJsonBody = Effect.fnUntraced(function* (response: Response, what: string) {
    const text = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: cause => new GitHubRequestFailed({ host, status: response.status, message: `GitHub answer unreadable: ${what}: ${String(cause)}` }),
    })
    if (!response.ok) {
      return yield* new GitHubRequestFailed({
        host,
        status: response.status,
        message: `GitHub request failed: ${what} answered ${response.status}: ${text.slice(0, 300)}`,
      })
    }
    if (text.trim() === '') {
      return null
    }
    return yield* decodeJsonBody(text).pipe(
      Effect.mapError(() => new GitHubRequestFailed({ host, status: response.status, message: `GitHub answer unreadable: ${what} is not JSON` })),
    )
  })

  const graphql = Effect.fn('GitHubPort.graphql')(function* (query: string, variables: GitHubGraphqlVariables) {
    const response = yield* sendAsViewer(roots.graphql, 'POST', { query, variables })
    const envelope = yield* readJsonBody(response, 'graphql').pipe(
      Effect.flatMap(decodeGraphqlEnvelope),
      Effect.catchTag('SchemaError', () =>
        Effect.fail(new GitHubRequestFailed({ host, status: response.status, message: 'GitHub answer unreadable: not a GraphQL answer' })),
      ),
    )
    const answer: GitHubGraphqlResponse = {
      data: envelope.data ?? null,
      errors: (envelope.errors ?? []).map(error => ({ message: error.message, type: error.type })),
      rateLimit: rateLimitFromHeaders(host, response.headers),
    }
    return answer
  })

  const rest = Effect.fn('GitHubPort.rest')(function* (request: GitHubRestRequest) {
    const response = yield* sendAsViewer(`${roots.rest}${request.path}`, request.method, request.body)
    const body = yield* readJsonBody(response, `${request.method} ${request.path}`)
    const answer: GitHubRestResponse = { status: response.status, body, rateLimit: rateLimitFromHeaders(host, response.headers) }
    return answer
  })

  const viewerLogin = Effect.gen(function* () {
    const response = yield* graphql('query PrCockpitViewer { viewer { login } }', {})
    const decoded = yield* decodeViewer(response.data).pipe(
      Effect.mapError(
        () => new GitHubRequestFailed({ host, status: null, message: `GitHub viewer unreadable: ${response.errors[0]?.message ?? 'no viewer in the answer'}` }),
      ),
    )
    return decoded.viewer.login
  }).pipe(Effect.withSpan('GitHubPort.viewerLogin'))

  const port: GitHubPort = { host, graphql, rest, viewerLogin }
  return port
})
