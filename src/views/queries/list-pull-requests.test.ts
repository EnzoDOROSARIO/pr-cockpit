import { describe, expect, it } from '@effect/vitest'
import type { KernelClient } from '@notrecode/web-plugin/client'
import { Effect, Option } from 'effect'
import type { Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { prCockpitPullRequestsList, PrCockpitProjectsUnavailable } from '../../contracts/pull-request-list-contract.ts'
import { makeInMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import { makePullRequestListEntry, makeRepositoryRef } from '../../testing/pull-request-fixtures.ts'
import { defaultPullRequestListParams, pullRequestListArgsOf } from '../pull-requests/pull-request-list-params.ts'
import { answerOperation, makeFakeKernelClient } from '../testing/fake-kernel-client.ts'
import { makePrCockpitKernel } from '../testing/pr-cockpit-kernel.ts'
import { nextPullRequestListCursorOf, pullRequestListItemsOf, PullRequestListUnreadable, readPullRequestListPage } from './list-pull-requests.ts'

const octoRepo = makeRepositoryRef()
const project = { path: '/work/octo-repo', name: 'octo-repo' }
const openArgs = pullRequestListArgsOf(defaultPullRequestListParams)

const withKernel = <A, E>(kernel: Layer.Layer<KernelClient>, program: Effect.Effect<A, E, KernelClient>) => program.pipe(Effect.provide(kernel))

describe('readPullRequestListPage', () => {
  it.effect('reads one page of the list through the kernel, stamped with when it arrived', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2026, 11, 13, 12, 0, 0))
      const kernel = yield* makePrCockpitKernel({
        projects: [project],
        origins: { [project.path]: octoRepo },
        forges: [makeInMemoryForgeStrategy({ viewer: 'ada', pullRequests: [makePullRequestListEntry({ number: 7, title: 'Fix login' })] })],
      })
      const page = yield* withKernel(kernel.layer, readPullRequestListPage(openArgs, Option.none()))
      expect(page.receivedAtMillis).toBe(Date.UTC(2026, 11, 13, 12, 0, 0))
      expect(pullRequestListItemsOf([page]).map(entry => entry.title)).toEqual(['Fix login'])
      expect(kernel.calls()).toEqual([
        {
          operation: 'prCockpit.pullRequests.list',
          input: { state: 'open', involvement: 'all', draft: 'any', review: 'any', checks: 'any', search: '', completeGroups: true },
        },
      ])
    }),
  )

  it.effect('loads the next page with the cursor the previous answer handed back', () =>
    Effect.gen(function* () {
      const entries = Array.from({ length: 105 }, (_, index) =>
        makePullRequestListEntry({ number: index + 1, updatedAt: new Date(Date.UTC(2026, 11, 1) + index * 60_000).toISOString() }),
      )
      const kernel = yield* makePrCockpitKernel({
        projects: [project],
        origins: { [project.path]: octoRepo },
        forges: [makeInMemoryForgeStrategy({ viewer: 'ada', pullRequests: entries })],
      })
      const pages = yield* withKernel(
        kernel.layer,
        Effect.gen(function* () {
          const first = yield* readPullRequestListPage(openArgs, Option.none())
          const cursor = nextPullRequestListCursorOf(first)
          expect(Option.isSome(cursor)).toBe(true)
          const second = yield* readPullRequestListPage(openArgs, cursor)
          return [first, second]
        }),
      )
      expect(Option.isNone(nextPullRequestListCursorOf(pages[1]!))).toBe(true)
      expect(pullRequestListItemsOf(pages)).toHaveLength(105)
      expect(kernel.calls().map(call => call.input)).toEqual([
        { state: 'open', involvement: 'all', draft: 'any', review: 'any', checks: 'any', search: '', completeGroups: true },
        { state: 'open', involvement: 'all', draft: 'any', review: 'any', checks: 'any', search: '', cursor: '{"github.com":"100"}' },
      ])
    }),
  )

  it.effect('shows once a pull request a later page repeats, under the involvement only the first page could tell', () =>
    Effect.gen(function* () {
      const entries = Array.from({ length: 105 }, (_, index) =>
        makePullRequestListEntry({ number: index + 1, updatedAt: new Date(Date.UTC(2026, 11, 1) + index * 60_000).toISOString() }),
      )
      const kernel = yield* makePrCockpitKernel({
        projects: [project],
        origins: { [project.path]: octoRepo },
        forges: [makeInMemoryForgeStrategy({ viewer: 'ada', pullRequests: entries, teamReviewRequests: [2] })],
      })
      const pages = yield* withKernel(
        kernel.layer,
        Effect.gen(function* () {
          const first = yield* readPullRequestListPage(openArgs, Option.none())
          return [first, yield* readPullRequestListPage(openArgs, nextPullRequestListCursorOf(first))]
        }),
      )
      const items = pullRequestListItemsOf(pages)
      expect(items).toHaveLength(105)
      expect(items.filter(entry => entry.number === 2).map(entry => entry.involvement)).toEqual(['review-requested'])
    }),
  )

  it.effect('fails with what to do when NOTREcode cannot list its projects', () =>
    Effect.gen(function* () {
      const kernel = makeFakeKernelClient([
        answerOperation(prCockpitPullRequestsList, () =>
          Effect.fail(new PrCockpitProjectsUnavailable({ message: 'NOTREcode projects unreadable', hint: 'Check the threads plugin.' })),
        ),
      ])
      const error = yield* Effect.flip(withKernel(kernel.layer, readPullRequestListPage(openArgs, Option.none())))
      expect(error).toEqual(new PullRequestListUnreadable({ message: 'NOTREcode projects unreadable', hint: 'Check the threads plugin.' }))
    }),
  )

  it.effect('fails in the page’s words when the call itself does not go through', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(withKernel(makeFakeKernelClient([]).layer, readPullRequestListPage(openArgs, Option.none())))
      expect(error).toEqual(
        new PullRequestListUnreadable({
          message:
            'Fake kernel client answers no prCockpit.pullRequests.list — this install does not allow it; ask the owner to expose it, or ⌘K › Traces to see the refusal',
          hint: null,
        }),
      )
    }),
  )
})
