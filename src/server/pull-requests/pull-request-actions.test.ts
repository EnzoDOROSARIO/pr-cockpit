import { describe, expect, it } from '@effect/vitest'
import { Effect, Fiber, Stream } from 'effect'
import { ForgeHost } from '../../domain/forge-repository.ts'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ThreadId } from '../../domain/thread-pull-request-link.ts'
import { makeInMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import type { InMemoryForgeOptions, InMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import { makePullRequestDetail, makePullRequestListEntry, makePullRequestTarget, makeRepositoryRef } from '../../testing/pull-request-fixtures.ts'
import { ProjectDirectory } from '../projects/project-directory.ts'
import type { PullRequestDetailOverrides } from '../../testing/pull-request-fixtures.ts'
import { makeThreadLinksTestServer } from '../../testing/thread-links-test-server.ts'
import { ForgeRequestFailed, ForgeSignInRequired } from '../forge/forge-strategy.ts'

const target = makePullRequestTarget(7)
const head = 'f3c2a1b0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4'
const pushed = '9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d'
const threadId = ThreadId.make('t1')
const created = Date.parse('2026-12-01T09:00:00Z')

const squash = PullRequestAction.cases.merge.make({ method: 'squash', expectedHeadSha: head })
const ready = PullRequestAction.cases.ready.make({})
const close = PullRequestAction.cases.close.make({})
const reopen = PullRequestAction.cases.reopen.make({})

const sevenWith = (overrides: PullRequestDetailOverrides = {}) =>
  makePullRequestDetail({ number: 7, title: 'Add the merge queue', headSha: head, updatedAt: '2026-12-13T10:00:00Z', ...overrides })

const serverWith = (forgeOptions: Partial<InMemoryForgeOptions> = {}, options: { readonly linked?: boolean } = {}) =>
  Effect.gen(function* () {
    const forge = makeInMemoryForgeStrategy({
      viewer: 'ada',
      forgeName: 'GitHub',
      details: [sevenWith()],
      pullRequests: [makePullRequestListEntry({ number: 7, title: 'Add the merge queue' })],
      ...forgeOptions,
    })
    const server = yield* makeThreadLinksTestServer({
      threads: [{ id: 't1', title: 'Queue merges', project: '/work/octo-repo', createdAt: created, updatedAt: created }],
      origins: { '/work/octo-repo': makeRepositoryRef() },
      forges: [forge],
    })
    if (options.linked !== false) {
      yield* server.provideDirectory(server.threadPullRequests.link({ threadId, text: '#7' }))
    }
    return { server, forge }
  })

const nextSignals = (server: Effect.Success<ReturnType<typeof serverWith>>['server'], count: number) =>
  Effect.gen(function* () {
    const follower = yield* server.refetchSignals.signals.pipe(Stream.take(count), Stream.runCollect, Effect.forkScoped)
    yield* Effect.yieldNow
    return follower
  })

const push = (forge: InMemoryForgeStrategy, overrides: PullRequestDetailOverrides = {}) => forge.updateDetail(sevenWith({ headSha: pushed, ...overrides }))

describe('PullRequestActions.run', () => {
  it.effect('merges with the method and the head commit the person saw, then tells every open view and refreshes the thread links', () =>
    Effect.gen(function* () {
      const { server, forge } = yield* serverWith()
      const feed = yield* server.badges.feed.pipe(Stream.take(2), Stream.runCollect, Effect.forkScoped)
      const signals = yield* nextSignals(server, 1)
      yield* Effect.yieldNow

      const listPullRequests = server.pullRequestList
        .list({})
        .pipe(
          Effect.provideService(
            ProjectDirectory,
            ProjectDirectory.of({ listProjects: Effect.succeed({ projects: [{ path: '/work/octo-repo', name: 'octo-repo' }], workingFolders: [] }) }),
          ),
        )
      yield* listPullRequests
      const searchesBefore = forge.searches().length

      const outcome = yield* server.actions.run({ pullRequest: target, action: squash })

      expect(outcome).toEqual({ _tag: 'Done' })
      expect(forge.actionRuns()).toEqual([{ pullRequest: target, action: squash }])
      yield* listPullRequests
      expect(forge.searches().length).toBeGreaterThan(searchesBefore)
      expect((yield* Fiber.join(signals)).map(signal => [signal.reason, signal.pullRequest])).toEqual([['invalidated', target]])
      const events = yield* Fiber.join(feed)
      expect(events[1]).toMatchObject({ _tag: 'Changed', threadId, badge: { state: 'merged' } })
      const [link] = yield* server.store.listThreadLinks(threadId)
      expect(link?.snapshot).toMatchObject({ state: 'merged' })
    }),
  )

  it.effect('reads the pull request fresh from the forge first, whatever detail is shared', () =>
    Effect.gen(function* () {
      const { server, forge } = yield* serverWith()
      forge.updateDetail(sevenWith({ merge: { status: 'clean', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions: ['ready'] } }))

      const outcome = yield* server.actions.run({ pullRequest: target, action: squash })

      expect(outcome).toEqual({ _tag: 'NotPermitted', message: 'Your GitHub permissions do not let you merge #7.' })
      expect(forge.actionRuns()).toEqual([])
    }),
  )

  it.effect('refuses, without asking the forge, an action the forge cannot run or a method the repository does not allow', () =>
    Effect.gen(function* () {
      const readyOnly = yield* serverWith({ capabilities: { actions: ['ready'], mergeMethods: ['squash'] } }, { linked: false })
      expect(yield* readyOnly.server.actions.run({ pullRequest: target, action: squash })).toEqual({
        _tag: 'NotPermitted',
        message: 'GitHub cannot merge a pull request from PR Cockpit.',
      })

      const { server, forge } = yield* serverWith(
        { capabilities: { actions: ['merge', 'ready'], mergeMethods: ['merge', 'squash', 'rebase'] } },
        { linked: false },
      )
      const mergeCommit = PullRequestAction.cases.merge.make({ method: 'merge', expectedHeadSha: head })
      expect(yield* server.actions.run({ pullRequest: target, action: mergeCommit })).toEqual({
        _tag: 'NotPermitted',
        message: 'This repository does not allow merge commits: use squash or rebase.',
      })
      expect([...readyOnly.forge.actionRuns(), ...forge.actionRuns()]).toEqual([])
    }),
  )

  it.effect('answers the new head when commits were pushed since the person looked, merging nothing', () =>
    Effect.gen(function* () {
      const { server, forge } = yield* serverWith()
      push(forge)

      expect(yield* server.actions.run({ pullRequest: target, action: squash })).toEqual({ _tag: 'HeadMoved', headSha: pushed })
      expect(forge.actionRuns()).toEqual([])
      expect((yield* server.details.detail(target))._tag === 'Found' && (yield* server.details.detail(target))).toMatchObject({ detail: { state: 'open' } })
    }),
  )

  it.effect('answers head moved when the forge itself refuses a merge whose head moved after the fresh read', () =>
    Effect.gen(function* () {
      const { server, forge } = yield* serverWith()
      forge.answerNextAction({ _tag: 'HeadMoved', headSha: pushed })

      expect(yield* server.actions.run({ pullRequest: target, action: squash })).toEqual({ _tag: 'HeadMoved', headSha: pushed })
      expect(forge.actionRuns()).toHaveLength(1)
    }),
  )

  it.effect('reports a merge the forge blocks with the forge’s own reason', () =>
    Effect.gen(function* () {
      const { server } = yield* serverWith({
        details: [sevenWith({ merge: { status: 'blocked', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions: ['merge'] } })],
      })

      expect(yield* server.actions.run({ pullRequest: target, action: squash })).toEqual({
        _tag: 'Blocked',
        message: 'In-memory forge: the repository’s rules block this merge',
      })
    }),
  )

  it.effect('marks a draft ready for review, and the shared detail shows it ready afterwards', () =>
    Effect.gen(function* () {
      const { server, forge } = yield* serverWith({ details: [sevenWith({ isDraft: true })] })

      expect(yield* server.actions.run({ pullRequest: target, action: ready })).toEqual({ _tag: 'Done' })
      expect(forge.actionRuns()).toEqual([{ pullRequest: target, action: ready }])
      const after = yield* server.details.detail(target)
      expect(after._tag === 'Found' && after.detail.isDraft).toBe(false)
      const [link] = yield* server.store.listThreadLinks(threadId)
      expect(link?.snapshot?.isDraft).toBe(false)
    }),
  )

  it.effect('closes and reopens through the operation, and an already closed or merged pull request is not a permission problem', () =>
    Effect.gen(function* () {
      const capabilities = { actions: ['merge', 'ready', 'close', 'reopen'] as const, mergeMethods: ['squash', 'rebase'] as const }
      const { server, forge } = yield* serverWith({ capabilities })
      expect(yield* server.actions.run({ pullRequest: target, action: close })).toEqual({ _tag: 'Done' })
      expect(forge.actionRuns().at(-1)).toEqual({ pullRequest: target, action: close })
      const closed = yield* server.details.detail(target)
      expect(closed._tag === 'Found' && closed.detail.state).toBe('closed')

      expect(yield* server.actions.run({ pullRequest: target, action: close })).toEqual({ _tag: 'Done' })
      expect(yield* server.actions.run({ pullRequest: target, action: reopen })).toEqual({ _tag: 'Done' })
      const opened = yield* server.details.detail(target)
      expect(opened._tag === 'Found' && opened.detail.state).toBe('open')

      const closedWithoutClosePermission = yield* serverWith({
        capabilities,
        details: [
          sevenWith({
            state: 'closed',
            closedAt: '2026-12-13T10:00:00Z',
            merge: { status: 'clean', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions: ['reopen'] },
          }),
        ],
      })
      expect(yield* closedWithoutClosePermission.server.actions.run({ pullRequest: target, action: close })).toEqual({ _tag: 'Done' })
      expect(closedWithoutClosePermission.forge.actionRuns()).toHaveLength(1)

      const merged = yield* serverWith({
        capabilities,
        details: [
          sevenWith({
            state: 'merged',
            mergedAt: '2026-12-13T10:00:00Z',
            merge: { status: 'clean', allowedMergeMethods: ['squash'], defaultMergeMethod: 'squash', viewerPermissions: [] },
          }),
        ],
      })
      expect(yield* merged.server.actions.run({ pullRequest: target, action: close })).toEqual({
        _tag: 'Blocked',
        message: 'octo-org/octo-repo#7 is already merged.',
      })
      expect(yield* merged.server.actions.run({ pullRequest: target, action: reopen })).toEqual({
        _tag: 'Blocked',
        message: 'octo-org/octo-repo#7 is already merged.',
      })
    }),
  )

  it.effect('answers a sign-in, a failed forge and a missing pull request as outcomes, and still tells views to read again after a failure', () =>
    Effect.gen(function* () {
      const host = ForgeHost.make('github.com')
      const signedOut = yield* serverWith(
        { viewer: new ForgeSignInRequired({ host, reason: 'signed-out', message: 'No GitHub account is signed in', hint: 'Run `gh auth login`.' }) },
        { linked: false },
      )
      expect(yield* signedOut.server.actions.run({ pullRequest: target, action: squash })).toEqual({
        _tag: 'SignInRequired',
        host,
        forgeName: 'GitHub',
        reason: 'signed-out',
        message: 'No GitHub account is signed in',
        hint: 'Run `gh auth login`.',
      })

      const { server, forge } = yield* serverWith()
      const signals = yield* nextSignals(server, 1)
      forge.answerNextAction(new ForgeRequestFailed({ host, message: 'GitHub did not confirm the merge of octo-org/octo-repo#7, which may have happened' }))
      expect(yield* server.actions.run({ pullRequest: target, action: squash })).toEqual({
        _tag: 'ForgeRequestFailed',
        host,
        forgeName: 'GitHub',
        message: 'GitHub did not confirm the merge of octo-org/octo-repo#7, which may have happened',
      })
      expect((yield* Fiber.join(signals)).map(signal => signal.reason)).toEqual(['invalidated'])

      const missing = yield* server.actions.run({ pullRequest: makePullRequestTarget(99), action: squash })
      expect(missing._tag).toBe('NotFound')
      const elsewhere = yield* server.actions.run({
        pullRequest: PullRequestTarget.make({ host: ForgeHost.make('gitlab.com'), repository: 'o/r', number: target.number }),
        action: squash,
      })
      expect(elsewhere).toEqual({ _tag: 'UnsupportedHost', host: 'gitlab.com', message: 'No forge PR Cockpit knows serves gitlab.com' })
    }),
  )
})
