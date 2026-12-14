import { describe, expect, it } from '@effect/vitest'
import { Effect, Redacted } from 'effect'
import { ForgeHost } from '../../domain/forge-repository.ts'
import { makeGitHubHttpPort } from './github-http-port.ts'
import { GitHubAuthUnavailable } from './github-port.ts'

interface SeenRequest {
  readonly url: string
  readonly method: string
  readonly authorization: string | null
  readonly body: unknown
}

/** A fetch that answers each request with the next scripted response and records what it was sent. */
const makeScriptedFetch = (responses: ReadonlyArray<() => Response>) => {
  const seen: Array<SeenRequest> = []
  let next = 0
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const headers = new Headers(init?.headers)
    seen.push({
      url: String(input),
      method: init?.method ?? 'GET',
      authorization: headers.get('authorization'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    })
    const respond = responses[next] ?? (() => Response.json({ message: 'no scripted response left' }, { status: 500 }))
    next += 1
    return respond()
  }
  return { fetch, seen: () => [...seen] }
}

/** A token source that hands out `token-1`, `token-2`… and counts the reads. */
const makeCountingTokenSource = () => {
  let reads = 0
  return {
    readToken: Effect.sync(() => {
      reads += 1
      return Redacted.make(`token-${reads}`)
    }),
    reads: () => reads,
  }
}

const rateLimitHeaders = { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4990', 'x-ratelimit-reset': '1797163200', 'x-ratelimit-resource': 'graphql' }

const host = ForgeHost.make('github.com')

const unauthorized = () => Response.json({ message: 'Bad credentials' }, { status: 401 })

describe('makeGitHubHttpPort', () => {
  it.effect("posts a GraphQL query with the viewer's token and reads the data and the rate limit", () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([() => Response.json({ data: { viewer: { login: 'ada' } } }, { headers: rateLimitHeaders })])
      const tokens = makeCountingTokenSource()
      const port = yield* makeGitHubHttpPort({ host, fetch: scripted.fetch, readToken: tokens.readToken })

      const response = yield* port.graphql('query { viewer { login } }', { first: 1 })

      expect(response.data).toEqual({ viewer: { login: 'ada' } })
      expect(response.errors).toEqual([])
      expect(response.rateLimit._tag === 'Some' ? { ...response.rateLimit.value, resetAt: response.rateLimit.value.resetAt.epochMilliseconds } : null).toEqual({
        host: 'github.com',
        resource: 'graphql',
        limit: 5000,
        remaining: 4990,
        resetAt: 1_797_163_200_000,
      })
      expect(scripted.seen()).toEqual([
        {
          url: 'https://api.github.com/graphql',
          method: 'POST',
          authorization: 'bearer token-1',
          body: { query: 'query { viewer { login } }', variables: { first: 1 } },
        },
      ])
    }),
  )

  it.effect('reads the token once and keeps it for later calls', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([() => Response.json({ data: {} }), () => Response.json({ data: {} })])
      const tokens = makeCountingTokenSource()
      const port = yield* makeGitHubHttpPort({ host, fetch: scripted.fetch, readToken: tokens.readToken })

      yield* port.graphql('query { a }', {})
      yield* port.graphql('query { b }', {})

      expect(tokens.reads()).toBe(1)
    }),
  )

  it.effect('reads the token again once when GitHub rejects it, and retries with the new one', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([() => Response.json({ message: 'Bad credentials' }, { status: 401 }), () => Response.json({ data: { ok: true } })])
      const tokens = makeCountingTokenSource()
      const port = yield* makeGitHubHttpPort({ host, fetch: scripted.fetch, readToken: tokens.readToken })

      const response = yield* port.graphql('query { ok }', {})

      expect(response.data).toEqual({ ok: true })
      expect(scripted.seen().map(request => request.authorization)).toEqual(['bearer token-1', 'bearer token-2'])
    }),
  )

  it.effect('reports signed-out when the new token is rejected too, without the token in the error', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([unauthorized, unauthorized, unauthorized])
      const tokens = makeCountingTokenSource()
      const port = yield* makeGitHubHttpPort({ host, fetch: scripted.fetch, readToken: tokens.readToken })

      const error = yield* Effect.flip(port.graphql('query { ok }', {}))

      expect(error).toMatchObject({ _tag: 'GitHubAuthUnavailable', reason: 'signed-out' })
      expect(tokens.reads()).toBe(2)
      expect(JSON.stringify(error)).not.toContain('token-')
    }),
  )

  it.effect('passes on a token source that cannot read a token', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([])
      const port = yield* makeGitHubHttpPort({
        host,
        fetch: scripted.fetch,
        readToken: Effect.fail(new GitHubAuthUnavailable({ host, reason: 'cli-missing', message: 'GitHub CLI not installed' })),
      })

      const error = yield* Effect.flip(port.viewerLogin)

      expect(error).toMatchObject({ _tag: 'GitHubAuthUnavailable', reason: 'cli-missing' })
      expect(scripted.seen()).toEqual([])
    }),
  )

  it.effect('reports a server error with its status', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([() => new Response('upstream down', { status: 502 })])
      const port = yield* makeGitHubHttpPort({ host, fetch: scripted.fetch, readToken: makeCountingTokenSource().readToken })

      const error = yield* Effect.flip(port.graphql('query { ok }', {}))

      expect(error).toMatchObject({ _tag: 'GitHubRequestFailed', status: 502 })
    }),
  )

  it.effect('reads the viewer login, and calls REST under the API root', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([() => Response.json({ data: { viewer: { login: 'ada' } } }), () => Response.json({ merged: true }, { status: 200 })])
      const port = yield* makeGitHubHttpPort({ host, fetch: scripted.fetch, readToken: makeCountingTokenSource().readToken })

      expect(yield* port.viewerLogin).toBe('ada')
      const merged = yield* port.rest({ method: 'PUT', path: '/repos/octo-org/octo-repo/pulls/1/merge', body: { merge_method: 'squash' } })

      expect(merged).toMatchObject({ status: 200, body: { merged: true } })
      expect(scripted.seen()[1]).toMatchObject({
        url: 'https://api.github.com/repos/octo-org/octo-repo/pulls/1/merge',
        method: 'PUT',
        body: { merge_method: 'squash' },
      })
    }),
  )

  it.effect('calls a GitHub Enterprise host under its own /api path', () =>
    Effect.gen(function* () {
      const scripted = makeScriptedFetch([() => Response.json({ data: {} })])
      const port = yield* makeGitHubHttpPort({
        host: ForgeHost.make('github.example.com'),
        fetch: scripted.fetch,
        readToken: makeCountingTokenSource().readToken,
      })

      yield* port.graphql('query { ok }', {})

      expect(scripted.seen()[0]?.url).toBe('https://github.example.com/api/graphql')
    }),
  )
})
