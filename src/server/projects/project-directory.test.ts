import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { Schema } from 'effect'
import type { WireError } from '@notrecode/kernel/errors'
import type { KernelShape } from '@notrecode/kernel/kernel-service'
import { makeKernelProjectDirectory } from './project-directory.ts'

/** A kernel that answers `projects.list` with `answer`, or fails every call with `error`. */
const kernelAnswering = (answer: Effect.Effect<Schema.Json, WireError>): Pick<KernelShape, 'invokeEncoded'> => ({
  invokeEncoded: operationId => (operationId === 'projects.list' ? answer : Effect.fail({ _tag: 'ResolutionError', message: `no operation ${operationId}` })),
})

describe('makeKernelProjectDirectory', () => {
  it.effect("reads each project's path and name from projects.list", () =>
    Effect.gen(function* () {
      const directory = makeKernelProjectDirectory(
        kernelAnswering(
          Effect.succeed({ projects: [{ path: '/work/octo-repo', name: 'octo-repo', addedAt: null, lastUsedAt: 1, threads: 2, position: null }] }),
        ),
      )

      expect(yield* directory.listProjects).toEqual([{ path: '/work/octo-repo', name: 'octo-repo' }])
    }),
  )

  it.effect('reports projects.list failing, with a hint', () =>
    Effect.gen(function* () {
      const directory = makeKernelProjectDirectory(kernelAnswering(Effect.fail({ _tag: 'ResolutionError', message: 'no implementation of projects.list' })))

      const error = yield* Effect.flip(directory.listProjects)

      expect(error._tag).toBe('PrCockpitProjectsUnavailable')
      expect(error.message).toContain('no implementation of projects.list')
      expect(error.hint).toContain('notre plugins list threads')
    }),
  )
})
