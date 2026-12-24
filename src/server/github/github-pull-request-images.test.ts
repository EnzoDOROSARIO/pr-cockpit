import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import type { PullRequestImageText, PullRequestImageUnavailableReason } from '../../domain/pull-request-image.ts'
import { PullRequestImageRefusal } from '../../domain/pull-request-image.ts'
import { makePng } from '../../testing/image-fixtures.ts'
import { makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import { makeReplayingGitHubPort } from '../../testing/replaying-github-port.ts'
import type { ReplayedGraphqlCall } from '../../testing/replaying-github-port.ts'
import { readPullRequestImage } from '../pull-requests/pull-request-image.ts'
import { makeForgeRegistry } from '../forge/forge-registry.ts'
import type { DownloadGitHubImage } from './github-image-download.ts'
import { makeGitHubImageDownload } from './github-image-download.ts'
import { gitHubImageAddressOf, gitHubRenderedImagesOf } from './github-pull-request-images.ts'
import { makeGitHubStrategy } from './github-strategy.ts'

const PNG = makePng(24, 16)
const UUID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0'
const ATTACHMENT = `https://github.com/user-attachments/assets/${UUID}`
const signed = (jwt: string) => `https://private-user-images.githubusercontent.com/1/2-${UUID}.png?jwt=${jwt}`
const target = makePullRequestTarget(7)
const description: PullRequestImageText = { _tag: 'Description' }
const remark = (id: string): PullRequestImageText => ({ _tag: 'Remark', id })

const camo = (hex: string) => `https://camo.githubusercontent.com/${hex}/${hex}`
const camoImage = (hex: string, written: string) => `<img src="${camo(hex)}" alt="" data-canonical-src="${written}" style="max-width: 100%;">`
const crossTextHtml = ({ operationName }: ReplayedGraphqlCall) => ({
  html:
    operationName === 'PrCockpitDescriptionHtml' ? camoImage('d1', 'https://example.com/description.png') : camoImage('c1', 'https://example.com/comment.png'),
})

const makeGitHub = (options: {
  readonly htmlOf: (call: ReplayedGraphqlCall, nth: number) => { readonly html: string; readonly pullRequestId?: string } | null
  readonly respond?: (url: string) => Response
}) =>
  Effect.gen(function* () {
    let reads = 0
    const urls: Array<string> = []
    const replay = makeReplayingGitHubPort({
      viewer: 'ada',
      answer: call => {
        reads += 1
        const text = options.htmlOf(call, reads)
        return {
          _tag: 'Answer',
          data:
            call.operationName === 'PrCockpitDescriptionHtml'
              ? { repository: { pullRequest: { id: 'PR_7', bodyHTML: text?.html ?? '' } } }
              : {
                  repository: { pullRequest: { id: 'PR_7' } },
                  node: text === null ? null : { bodyHTML: text.html, ofComment: { id: text.pullRequestId ?? 'PR_7' } },
                },
        }
      },
    })
    const download = yield* makeGitHubImageDownload({
      fetch: async input => {
        urls.push(String(input))
        return await Promise.resolve(options.respond?.(String(input)) ?? new Response(PNG))
      },
    })
    const registry = makeForgeRegistry([yield* makeGitHubStrategy(replay.port, download)])
    return {
      image: (text: PullRequestImageText, address: string) => readPullRequestImage(registry, { pullRequest: target, text, address }),
      calls: replay.graphqlCalls,
      urls,
    }
  })

const found = { _tag: 'Found', mediaType: 'image/png', bytes: PNG }
const unavailable = (reason: PullRequestImageUnavailableReason) => ({ _tag: 'Unavailable', reason })

describe('gitHubRenderedImagesOf', () => {
  it('reads the images and the sources of a picture, whatever the order of their attributes', () => {
    const html = [
      '<p><a href="https://example.com"><picture>',
      `<source media="(prefers-color-scheme: dark)" srcset="${camo('d1')}" data-canonical-src="https://example.com/dark.svg?a=1&amp;b=2">`,
      `<img data-canonical-src='https://example.com/light.svg' alt="a > b" src=${camo('e1')} />`,
      '</picture></a></p>',
    ].join('\n')
    expect(gitHubRenderedImagesOf(html)).toEqual([
      { address: camo('d1'), written: 'https://example.com/dark.svg?a=1&b=2' },
      { address: camo('e1'), written: 'https://example.com/light.svg' },
    ])
  })

  it('takes no image out of a comment, an attribute or a text', () => {
    const image = camoImage('a1', 'https://example.com/a.png')
    const inAttribute = image.replaceAll('"', '&quot;')
    expect(gitHubRenderedImagesOf(`<!-- ${image} --><a title="<img src='${camo('a1')}'>">x</a><b title="${inAttribute}"></b>&lt;img src="x"&gt;`)).toEqual([])
  })
})

describe('gitHubImageAddressOf', () => {
  it('finds an image by the address written, by its own, or by its attachment', () => {
    const raw = 'https://raw.githubusercontent.com/octo-org/octo-repo/main/a.png'
    const images = [
      { address: camo('a1'), written: 'https://example.com/a b.png' },
      { address: raw, written: null },
      { address: signed('x'), written: null },
    ]
    expect(gitHubImageAddressOf(images, 'https://example.com/a%20b.png')).toBe(camo('a1'))
    expect(gitHubImageAddressOf(images, raw)).toBe(raw)
    expect(gitHubImageAddressOf(images, ATTACHMENT)).toBe(signed('x'))
    expect(gitHubImageAddressOf(images, `https://github.com/octo-org/octo-repo/assets/1/${UUID}`)).toBe(signed('x'))
    expect(gitHubImageAddressOf(images, `https://example.com/user-attachments/assets/${UUID}`)).toBeNull()
    expect(gitHubImageAddressOf(images, 'https://example.com/other.png')).toBeNull()
  })
})

describe('GitHub pull request images', () => {
  it.effect('downloads an image of the description or of a comment from where GitHub loads it', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({
        htmlOf: ({ operationName }) => ({ html: camoImage(operationName === 'PrCockpitDescriptionHtml' ? 'd1' : 'c1', 'https://example.com/a.png') }),
      })
      expect(yield* gitHub.image(description, 'https://example.com/a.png')).toEqual(found)
      expect(yield* gitHub.image(remark('IC_1'), 'https://example.com/a.png')).toEqual(found)
      expect(gitHub.urls).toEqual([camo('d1'), camo('c1')])
      expect(gitHub.calls().map(({ variables }) => variables['subjectId'])).toEqual([undefined, 'IC_1'])
    }),
  )

  it.effect('downloads nothing for an image the text does not show', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({ htmlOf: () => ({ html: camoImage('a1', 'https://example.com/a.png') }) })
      expect(yield* gitHub.image(description, 'https://example.com/b.png')).toEqual(unavailable('missing'))
      expect(yield* gitHub.image(description, 'http://127.0.0.1:7340/')).toEqual(unavailable('missing'))
      expect(gitHub.urls).toEqual([])
      expect(gitHub.calls()).toHaveLength(1)
    }),
  )

  it.effect('downloads nothing for an address missing from the description', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({ htmlOf: () => ({ html: camoImage('a1', 'https://example.com/a.png') }) })
      const answer = yield* gitHub.image(description, camo('b1'))
      expect(gitHub.urls).toEqual([])
      expect(answer).toEqual(unavailable('missing'))
    }),
  )

  it.effect('downloads nothing for an address missing from the named comment', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({ htmlOf: () => ({ html: camoImage('a1', 'https://example.com/a.png') }) })
      const answer = yield* gitHub.image(remark('IC_1'), camo('b1'))
      expect(gitHub.calls().map(({ variables }) => variables['subjectId'])).toEqual(['IC_1'])
      expect(gitHub.urls).toEqual([])
      expect(answer).toEqual(unavailable('missing'))
    }),
  )

  it.effect('downloads nothing for an address shown in another text than the named one', () =>
    Effect.gen(function* () {
      const descriptionNamed = yield* makeGitHub({ htmlOf: crossTextHtml })
      const fromDescription = yield* descriptionNamed.image(description, camo('c1'))
      expect(descriptionNamed.urls).toEqual([])
      expect(fromDescription).toEqual(unavailable('missing'))

      const commentNamed = yield* makeGitHub({ htmlOf: crossTextHtml })
      const fromComment = yield* commentNamed.image(remark('IC_1'), camo('d1'))
      expect(commentNamed.urls).toEqual([])
      expect(fromComment).toEqual(unavailable('missing'))
    }),
  )

  it.effect('downloads nothing for a text of another pull request, or for none', () =>
    Effect.gen(function* () {
      const other = yield* makeGitHub({ htmlOf: () => ({ html: camoImage('a1', 'https://example.com/a.png'), pullRequestId: 'PR_8' }) })
      expect(yield* other.image(remark('IC_8'), 'https://example.com/a.png')).toEqual(unavailable('missing'))
      expect(other.urls).toEqual([])

      const none = yield* makeGitHub({ htmlOf: () => null })
      expect(yield* none.image(remark('IC_9'), 'https://example.com/a.png')).toEqual(unavailable('missing'))
      expect(none.urls).toEqual([])
    }),
  )

  it.effect('downloads nothing from a server outside the list, even one the text names', () =>
    Effect.gen(function* () {
      const local = 'http://127.0.0.1:7340/a.png'
      const gitHub = yield* makeGitHub({ htmlOf: () => ({ html: `<img src="${local}">` }) })
      expect(yield* gitHub.image(description, local)).toEqual(unavailable('address'))
      expect(gitHub.urls).toEqual([])
    }),
  )

  it.effect('reads a text once for all its images', () =>
    Effect.gen(function* () {
      const names = Array.from({ length: 12 }, (_, index) => `https://example.com/${index}.png`)
      const gitHub = yield* makeGitHub({ htmlOf: () => ({ html: names.map((name, index) => camoImage(`a${index}`, name)).join('') }) })
      const answers = yield* Effect.forEach(names, name => gitHub.image(remark('IC_1'), name), { concurrency: 'unbounded' })
      expect(answers).toEqual(names.map(() => found))
      expect(gitHub.calls()).toHaveLength(1)
    }),
  )

  it.effect('reads the text again, once, when its signed addresses have run out', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({
        htmlOf: (_call, nth) => ({ html: `<img src="${signed(`read${nth}`)}">` }),
        respond: url => (url === signed('read1') ? new Response(null, { status: 404 }) : new Response(PNG)),
      })
      expect(yield* Effect.all([gitHub.image(description, ATTACHMENT), gitHub.image(description, ATTACHMENT)], { concurrency: 'unbounded' })).toEqual([
        found,
        found,
      ])
      expect(gitHub.calls()).toHaveLength(2)
      expect(gitHub.urls).toEqual([signed('read1'), signed('read1'), signed('read2'), signed('read2')])
    }),
  )

  it.effect('tells the image is unavailable, without its address, when the new one is refused too', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({
        htmlOf: (_call, nth) => ({ html: `<img src="${signed(`read${nth}`)}">` }),
        respond: () => new Response(null, { status: 404 }),
      })
      const answer = yield* gitHub.image(description, ATTACHMENT)
      expect(answer).toEqual(unavailable('status'))
      expect(JSON.stringify(answer)).not.toMatch(/private-user-images|404/u)
      expect(gitHub.calls()).toHaveLength(2)
      expect(gitHub.urls).toHaveLength(2)
    }),
  )

  it.effect('passes only the reason an image is unavailable, without its status', () =>
    Effect.gen(function* () {
      for (const reason of PullRequestImageRefusal.literals) {
        const replay = makeReplayingGitHubPort({
          viewer: 'ada',
          answer: () => ({ _tag: 'Answer', data: { repository: { pullRequest: { id: 'PR_7', bodyHTML: camoImage('a1', 'https://example.com/a.png') } } } }),
        })
        const download: DownloadGitHubImage = () => Effect.succeed({ _tag: 'Refused', reason, status: 404 })
        const strategy = yield* makeGitHubStrategy(replay.port, download)
        const answer = yield* readPullRequestImage(makeForgeRegistry([strategy]), {
          pullRequest: target,
          text: description,
          address: 'https://example.com/a.png',
        })
        expect(answer).toEqual(unavailable(reason))
        expect(JSON.stringify(answer)).not.toContain('404')
      }
    }),
  )

  it.effect('keeps the addresses for less time than their signature, and reads again for an image added since', () =>
    Effect.gen(function* () {
      const gitHub = yield* makeGitHub({
        htmlOf: (_call, nth) => ({ html: nth === 1 ? '' : `<img src="${signed(`read${nth}`)}">` }),
      })
      expect(yield* gitHub.image(description, ATTACHMENT)).toEqual(unavailable('missing'))
      yield* TestClock.adjust('6 seconds')
      expect(yield* gitHub.image(description, ATTACHMENT)).toEqual(found)
      expect(yield* gitHub.image(description, ATTACHMENT)).toEqual(found)
      expect(gitHub.calls()).toHaveLength(2)

      yield* TestClock.adjust('121 seconds')
      expect(yield* gitHub.image(description, ATTACHMENT)).toEqual(found)
      expect(gitHub.urls.at(-1)).toBe(signed('read3'))
    }),
  )

  it.effect('has no image without a downloader', () =>
    Effect.gen(function* () {
      const replay = makeReplayingGitHubPort({
        viewer: 'ada',
        answer: () => ({ _tag: 'Answer', data: { repository: { pullRequest: { id: 'PR_7', bodyHTML: camoImage('a1', 'https://example.com/a.png') } } } }),
      })
      const strategy = yield* makeGitHubStrategy(replay.port)
      const image = yield* strategy.pullRequestImage(target, { text: description, address: 'https://example.com/a.png' })
      expect(image).toEqual(unavailable('network'))
    }),
  )

  it.effect('puts nothing GitHub rendered in a failure', () =>
    Effect.gen(function* () {
      const replay = makeReplayingGitHubPort({
        viewer: 'ada',
        answer: () => ({ _tag: 'Answer', data: { repository: { pullRequest: { id: 7, bodyHTML: `<img src="${signed('secret')}">` } } } }),
      })
      const answer = yield* readPullRequestImage(makeForgeRegistry([yield* makeGitHubStrategy(replay.port)]), {
        pullRequest: target,
        text: description,
        address: ATTACHMENT,
      })
      expect(answer._tag).toBe('ForgeRequestFailed')
      expect(JSON.stringify(answer)).not.toMatch(/secret|private-user-images/u)
    }),
  )
})
