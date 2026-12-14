import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { Locator, TestHost } from '@effect/ui/testing'
import { describe, expect, it } from '@effect/vitest'
import { IslandParams } from '@notrecode/web-plugin'
import { KernelClient } from '@notrecode/web-plugin/client'
import type { TransportClient } from '@notrecode/web-plugin/client'
import { Effect, Layer, Schema } from 'effect'
import { prCockpitForgesList } from '../../contracts/forges-list-contract.ts'
import { makeForgeRegistry } from '../../server/forge/forge-registry.ts'
import { ForgeSignInRequired } from '../../server/forge/forge-strategy.ts'
import { listForgeSummaries } from '../../server/forge/forge-summaries.ts'
import { makeInMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import type { InMemoryForgeOptions } from '../../testing/in-memory-forge-strategy.ts'
import { makePullRequestListEntry, makeRepositoryRef } from '../../testing/pull-request-fixtures.ts'
import { makePrCockpitKernel } from '../testing/pr-cockpit-kernel.ts'
import { PullRequestListPanel } from './pull-request-list-panel.ts'

const project = { path: '/work/octo-repo', name: 'octo-repo' }
const encodeForges = Schema.encodeEffect(Schema.toCodecJson(prCockpitForgesList.output))
const decodeForges = Schema.decodeUnknownEffect(Schema.toCodecJson(prCockpitForgesList.output))

/** The real server over in-memory forges, with prCockpit.forges.list answered by the real summaries (or failing). */
const kernelWith = (forges: ReadonlyArray<InMemoryForgeOptions>, options: { readonly forgesFail?: boolean } = {}) =>
  Effect.gen(function* () {
    const strategies = forges.map(makeInMemoryForgeStrategy)
    const inner = yield* makePrCockpitKernel({ projects: [project], origins: { [project.path]: makeRepositoryRef() }, forges: strategies })
    const innerClient = yield* Effect.gen(function* () {
      return yield* KernelClient
    }).pipe(Effect.provide(inner.layer))
    let forgeReads = 0
    const client: TransportClient = {
      invoke: (operation, input) => {
        if (operation.id !== prCockpitForgesList.id) {
          return innerClient.invoke(operation, input)
        }
        forgeReads += 1
        if (options.forgesFail === true) {
          return Effect.fail({ _tag: 'OperationDenied', message: 'Probe: forges.list is unavailable' }) as never
        }
        return listForgeSummaries(makeForgeRegistry(strategies.map(forge => forge.strategy))).pipe(
          Effect.flatMap(encodeForges),
          Effect.flatMap(decodeForges),
          Effect.orDie,
        ) as never
      },
      stream: (operation, input, streamOptions) => innerClient.stream(operation, input, streamOptions),
    }
    return { layer: Layer.succeed(KernelClient, client), forgeReads: () => forgeReads }
  })

const withPanel = <A, E, R>(kernel: Layer.Layer<KernelClient>, body: (play: HtmlPlay.HtmlPlay<any, any, any>) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(PullRequestListPanel, {})
    return yield* body(play)
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(kernel, Layer.succeed(IslandParams, {}), TestHost.layer())))

const gitHub = (viewer: InMemoryForgeOptions['viewer']): InMemoryForgeOptions => ({
  viewer,
  forgeName: 'GitHub',
  pullRequests: [makePullRequestListEntry({ number: 7, title: 'Fix login' })],
})

const signedOut = new ForgeSignInRequired({
  host: 'github.com',
  reason: 'signed-out',
  message: 'No GitHub account is signed in',
  hint: 'Run `gh auth login --hostname github.com`.',
} as never)

describe('probe T2: who you are signed in as, in the Pull requests panel', () => {
  it.effect('P1 shows "Signed in to GitHub as @ada" beside the rows it lists', () =>
    Effect.gen(function* () {
      const kernel = yield* kernelWith([gitHub('ada')])
      yield* withPanel(kernel.layer, play =>
        Effect.gen(function* () {
          yield* play.expect(Locator.text('Signed in to GitHub as @ada')).toExist()
          yield* play.expect(Locator.text('Fix login')).toExist()
        }),
      )
    }),
  )

  it.effect('P2 reads prCockpit.forges.list when the panel opens', () =>
    Effect.gen(function* () {
      const kernel = yield* kernelWith([gitHub('ada')])
      yield* withPanel(kernel.layer, () => Effect.void)
      expect(kernel.forgeReads()).toBeGreaterThanOrEqual(1)
    }),
  )

  it.effect('P3 reads it again on Refresh', () =>
    Effect.gen(function* () {
      const kernel = yield* kernelWith([gitHub('ada')])
      yield* withPanel(kernel.layer, play =>
        Effect.gen(function* () {
          yield* play.expect(Locator.text('Signed in to GitHub as @ada')).toExist()
          const before = kernel.forgeReads()
          yield* play.click(HtmlLocator.role('button', { name: 'Refresh' }))
          yield* play.expect(Locator.text('Signed in to GitHub as @ada')).toExist()
          expect(kernel.forgeReads()).toBeGreaterThan(before)
        }),
      )
    }),
  )

  it.effect('P4 says nothing of a forge that needs a sign-in', () =>
    Effect.gen(function* () {
      const kernel = yield* kernelWith([gitHub(signedOut)])
      yield* withPanel(kernel.layer, play => play.expect(Locator.text('Signed in to')).toBeAbsent())
      expect(kernel.forgeReads()).toBeGreaterThanOrEqual(1)
    }),
  )

  it.effect('P5 keeps the list working, and says nothing, when the forges cannot be read', () =>
    Effect.gen(function* () {
      const kernel = yield* kernelWith([gitHub('ada')], { forgesFail: true })
      yield* withPanel(kernel.layer, play =>
        Effect.gen(function* () {
          yield* play.expect(Locator.text('Fix login')).toExist()
          yield* play.expect(Locator.text('Signed in to')).toBeAbsent()
        }),
      )
    }),
  )

  it.effect('P6 names every signed-in forge', () =>
    Effect.gen(function* () {
      const kernel = yield* kernelWith([gitHub('ada'), { viewer: 'grace', host: 'git.example.com', forgeName: 'Example Forge' }])
      yield* withPanel(kernel.layer, play =>
        Effect.gen(function* () {
          yield* play.expect(Locator.text('Signed in to GitHub as @ada')).toExist()
          yield* play.expect(Locator.text('Signed in to Example Forge as @grace')).toExist()
        }),
      )
    }),
  )
})
