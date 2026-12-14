import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@effect/vitest'
import { LENT, LENT_GLOBAL, unlentNames } from './lent-modules.ts'

const outDir = fileURLToPath(new URL('../src/ui/', import.meta.url))

/** The island bundles `node --run build` writes (scripts/build-ui.ts `ISLANDS`). */
const ISLAND_BUNDLES = ['pull-request-list.js', 'pull-request-detail.js', 'thread-pull-requests.js', 'thread-pull-request-badge.js']

/**
 * What a built bundle reads from the page: each `load(specifier)` with the names it destructures from it (`*` for the
 * whole namespace), as the build's rewrite writes them, minified or not: `{Command:e,Query:r}=await
 * globalThis.__notrecodeWebApi.load(`@effect/ui`)`, or `e=(await globalThis.__notrecodeWebApi.load("effect"))`.
 */
const readsOf = (code: string): ReadonlyArray<{ readonly specifier: string; readonly names: ReadonlyArray<string> }> => {
  const load = String.raw`\(?\s*await\s+globalThis\.${LENT_GLOBAL}\.load\(\s*[\x60"']([^\x60"']+)[\x60"']\s*\)\s*\)?`
  const named = [...code.matchAll(new RegExp(String.raw`\{([^{}]*)\}\s*=\s*${load}`, 'gu'))].map(match => ({
    specifier: match[2] ?? '',
    names: (match[1] ?? '')
      .split(',')
      .map(binding => binding.trim().split(':')[0]?.trim() ?? '')
      .filter(name => name !== '' && !name.startsWith('...')),
  }))
  const whole = [...code.matchAll(new RegExp(String.raw`[\w$]\s*=\s*${load}`, 'gu'))].map(match => ({ specifier: match[1] ?? '', names: ['*'] }))
  return [...named, ...whole]
}

describe('what the built islands read from the page', () => {
  it.each(ISLAND_BUNDLES)('%s reads only what the page lends', bundle => {
    const file = `${outDir}${bundle}`
    const code = (() => {
      try {
        return readFileSync(file, 'utf8')
      } catch {
        throw new Error(`${file} is missing: run node --run build first (node --run check does)`)
      }
    })()
    const reads = readsOf(code)
    // Every `load(` of the bundle was read: a form this test does not know would otherwise pass unchecked.
    expect(reads).toHaveLength(code.split(`${LENT_GLOBAL}.load(`).length - 1)
    expect(reads.map(read => read.specifier)).toContain('@effect/ui')
    expect(
      reads.flatMap(read =>
        unlentNames(
          read.specifier,
          read.names.filter(name => name !== '*' || LENT[read.specifier] !== 'module'),
        ),
      ),
    ).toEqual([])
  })

  it('finds no bundle it does not check', () => {
    expect(readdirSync(outDir).filter(name => name.endsWith('.js'))).toEqual(expect.arrayContaining(ISLAND_BUNDLES))
    expect(readdirSync(outDir).filter(name => name.endsWith('.js') && !ISLAND_BUNDLES.includes(name))).toEqual([])
  })

  it('refuses what the page answers no export of, as the tests stand-ins do', async () => {
    expect(unlentNames('@effect/ui', ['Command', 'Query'])).toEqual(['Query from @effect/ui'])
    expect(unlentNames('@notrecode/web-plugin/panel', ['PanelParts'])).toEqual([])
    expect(unlentNames('effect/Stream', ['tick'])).toEqual(['tick from effect/Stream'])
    // The kernel has no root module: a contract's `defineOperation` is lent from its subpath only.
    expect(unlentNames('@notrecode/kernel/operation', ['defineOperation'])).toEqual([])
    expect(unlentNames('@notrecode/kernel', ['defineOperation'])).toEqual(['defineOperation from @notrecode/kernel'])
    // A view's `@effect/ui` and `effect` in the tests: only what the page lends (vitest.config.ts `lentPackagesForViews`).
    const ui: object = await import(/* @vite-ignore */ `${'pr-cockpit-lent:'}@effect/ui`)
    expect(Object.keys(ui).toSorted()).toEqual(Object.keys(LENT['@effect/ui'] ?? {}).toSorted())
    expect(ui).not.toHaveProperty('Query')
    const effect: object = await import(/* @vite-ignore */ `${'pr-cockpit-lent:'}effect`)
    expect(effect).toHaveProperty('Stream.callback')
    expect(effect).not.toHaveProperty('Stream.tick')
  })
})
