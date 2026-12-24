import { afterEach, beforeEach, describe, expect, it, vi } from '@effect/vitest'
import { Effect, Exit, Fiber, Scope } from 'effect'
import { prCockpitPullRequestsImage } from '../../contracts/pull-request-image-contract.ts'
import type { PullRequestImage } from '../../domain/pull-request-image.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { answerOperation, makeFakeKernelClient } from '../testing/fake-kernel-client.ts'
import { drawPullRequestImage } from './draw-pull-request-image.ts'

const written = { pullRequest: makePullRequestTarget(7), subjectId: 'IC_1', address: 'https://example.com/a.png', width: null, height: null }

const makePage = () => {
  const live = new Set<string>()
  const loaded: Array<string> = []
  const watching = new Set<(entries: ReadonlyArray<{ readonly isIntersecting: boolean }>) => void>()
  const page = {
    live: () => [...live],
    loaded,
    canDecode: true,
    watching: () => watching.size,
    scroll: (isIntersecting: boolean) => {
      for (const tell of watching) {
        tell([{ isIntersecting }])
      }
    },
  }
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly tell: (entries: ReadonlyArray<{ readonly isIntersecting: boolean }>) => void
      constructor(tell: (entries: ReadonlyArray<{ readonly isIntersecting: boolean }>) => void) {
        this.tell = tell
      }
      observe() {
        watching.add(this.tell)
      }
      disconnect() {
        watching.delete(this.tell)
      }
    },
  )
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      naturalWidth = 200
      naturalHeight = 100
      async decode() {
        loaded.push(this.src)
        await (page.canDecode ? Promise.resolve() : Promise.reject(new Error('broken')))
      }
    },
  )
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ drawImage: () => undefined }),
      toBlob: (done: (blob: Blob) => void, type: string) => done(new Blob(['png'], { type })),
    }),
  })
  vi.spyOn(URL, 'createObjectURL').mockImplementation(object => {
    const url = `blob:${'type' in object ? object.type : 'other'}`
    live.add(url)
    return url
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => void live.delete(url))
  return page
}

const clientWith = (image: PullRequestImage | null) =>
  makeFakeKernelClient([
    answerOperation(prCockpitPullRequestsImage, () =>
      Effect.succeed(image === null ? { _tag: 'Unavailable', reason: 'missing' } : { _tag: 'Found', ...image }),
    ),
  ])

const bytes = new Uint8Array([1, 2, 3])

describe('drawPullRequestImage', () => {
  let page: ReturnType<typeof makePage>
  beforeEach(() => {
    page = makePage()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const drawn = (image: PullRequestImage | null, size: { readonly width: string | null; readonly height: string | null } = written) =>
    Effect.gen(function* () {
      const scope = yield* Scope.make()
      const client = clientWith(image)
      const running = yield* Effect.forkChild(
        drawPullRequestImage(document.createElement('span'), { ...written, ...size }).pipe(Scope.provide(scope), Effect.provide(client.layer)),
        { startImmediately: true },
      )
      page.scroll(true)
      return { answer: yield* Fiber.join(running), leave: Scope.close(scope, Exit.void), calls: client.calls }
    })

  it.effect('asks for the image only once its place nears the screen', () =>
    Effect.gen(function* () {
      const client = clientWith({ mediaType: 'image/png', bytes })
      const running = yield* Effect.forkChild(drawPullRequestImage(document.createElement('span'), written).pipe(Effect.scoped, Effect.provide(client.layer)), {
        startImmediately: true,
      })
      page.scroll(false)
      expect(client.calls()).toEqual([])

      page.scroll(true)
      yield* Fiber.join(running)
      expect(client.calls().map(({ operation, input }) => ({ operation, input }))).toEqual([
        {
          operation: 'prCockpit.pullRequests.image',
          input: { pullRequest: written.pullRequest, text: { _tag: 'Remark', id: 'IC_1' }, address: 'https://example.com/a.png' },
        },
      ])
      expect(page.watching()).toBe(0)
    }),
  )

  it.effect('names the description in the request when there is no subject', () =>
    Effect.gen(function* () {
      const client = clientWith(null)
      const running = yield* Effect.forkChild(
        drawPullRequestImage(document.createElement('span'), { ...written, subjectId: null }).pipe(Effect.scoped, Effect.provide(client.layer)),
        { startImmediately: true },
      )
      page.scroll(true)
      expect(yield* Fiber.join(running)).toBeNull()
      expect(client.calls().map(({ operation, input }) => ({ operation, input }))).toEqual([
        {
          operation: 'prCockpit.pullRequests.image',
          input: { pullRequest: written.pullRequest, text: { _tag: 'Description' }, address: 'https://example.com/a.png' },
        },
      ])
    }),
  )

  it.effect('gives the image an address of the page, and frees it when its place leaves', () =>
    Effect.gen(function* () {
      const { answer, leave } = yield* drawn({ mediaType: 'image/gif', bytes })
      expect(answer).toEqual({ url: 'blob:image/gif', width: null })
      expect(page.live()).toEqual(['blob:image/gif'])
      yield* leave
      expect(page.live()).toEqual([])
    }),
  )

  it.effect('draws an SVG to a PNG: no address of the page is ever one of an SVG', () =>
    Effect.gen(function* () {
      const { answer } = yield* drawn({ mediaType: 'image/svg+xml', bytes }, { width: null, height: '32' })
      expect(answer).toEqual({ url: 'blob:image/png', width: '64' })
      expect(page.live()).toEqual(['blob:image/png'])
      expect(page.loaded).toEqual(['data:image/svg+xml;base64,AQID', 'blob:image/png'])
    }),
  )

  it.effect('has nothing to show for an image the server does not have, or that does not decode', () =>
    Effect.gen(function* () {
      const missing = yield* drawn(null)
      expect(missing.answer).toBeNull()
      expect(page.live()).toEqual([])

      page.canDecode = false
      const broken = yield* drawn({ mediaType: 'image/png', bytes })
      expect(broken.answer).toBeNull()
      yield* broken.leave
      expect(page.live()).toEqual([])
      expect((yield* drawn({ mediaType: 'image/svg+xml', bytes })).answer).toBeNull()
    }),
  )
})
