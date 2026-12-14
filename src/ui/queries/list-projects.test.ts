import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { makeFakeKernelClient } from '../testing/fake-kernel-client.ts'
import { makePrCockpitKernel } from '../testing/pr-cockpit-kernel.ts'
import { ProjectListUnreadable, readProjects } from './list-projects.ts'

describe('readProjects', () => {
  it.effect('reads the NOTREcode projects as the options of the project filter, in the order NOTREcode lists them', () =>
    Effect.gen(function* () {
      const kernel = yield* makePrCockpitKernel({
        projects: [
          { path: '/work/notes', name: 'notes' },
          { path: '/work/octo-repo', name: 'octo-repo' },
        ],
        origins: {},
        forges: [],
      })
      const projects = yield* readProjects().pipe(Effect.provide(kernel.layer))
      expect(projects).toEqual([
        { path: '/work/notes', name: 'notes' },
        { path: '/work/octo-repo', name: 'octo-repo' },
      ])
    }),
  )

  it.effect('fails in the page’s words when the call itself does not go through', () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(readProjects().pipe(Effect.provide(makeFakeKernelClient([]).layer)))
      expect(error).toBeInstanceOf(ProjectListUnreadable)
      expect(error.message).toMatch(/^Fake kernel client answers no projects\.list/u)
    }),
  )
})
