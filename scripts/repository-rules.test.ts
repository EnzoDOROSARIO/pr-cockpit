import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@effect/vitest'
import { Schema } from 'effect'
import { prCockpitOperations } from '../src/contracts/pr-cockpit-operations.ts'
import { prCockpitViewExposures } from '../src/exposures.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

const sourceFiles = (pattern: string): ReadonlyArray<string> =>
  globSync(pattern, { cwd: root, exclude: name => name === 'node_modules' || name === 'ui' }).map(file => file.split('\\').join('/'))

const isTest = (file: string): boolean => file.endsWith('.test.ts') || file.startsWith('src/testing/') || file.startsWith('src/views/testing/')

const IMPORT_SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/gu

/** Each import of `file`, relative ones resolved to a path from the repository root (`src/domain/x.ts`). */
const importsOf = (file: string): ReadonlyArray<string> =>
  [...readFileSync(`${root}${file}`, 'utf8').matchAll(IMPORT_SPECIFIER)].map(match => {
    const specifier = match[1] ?? ''
    return specifier.startsWith('.')
      ? relative(root, resolve(root, dirname(file), specifier))
          .split('\\')
          .join('/')
      : specifier
  })

/** Every import of the files matching `files` that `allowed` refuses, as `file → import`. */
const violations = (files: ReadonlyArray<string>, allowed: (imported: string) => boolean): ReadonlyArray<string> =>
  files.flatMap(file => importsOf(file).flatMap(imported => (allowed(imported) ? [] : [`${file} → ${imported}`])))

const isRelativeInto = (imported: string, ...folders: ReadonlyArray<string>): boolean => folders.some(folder => imported.startsWith(folder))
const isPackage = (imported: string): boolean =>
  !imported.startsWith('src/') && !imported.startsWith('test/') && !imported.startsWith('scripts/') && !imported.startsWith('..')

const plugin = sourceFiles('src/**/*.ts').filter(file => !isTest(file))

describe('layers', () => {
  it('keeps src/domain/ forge-neutral and free of every other layer: it imports effect and itself only', () => {
    expect(
      violations(
        plugin.filter(file => file.startsWith('src/domain/')),
        imported => imported === 'effect' || isRelativeInto(imported, 'src/domain/'),
      ),
    ).toEqual([])
  })

  it('builds src/contracts/ on src/domain/ only, so the views can import both', () => {
    expect(
      violations(
        plugin.filter(file => file.startsWith('src/contracts/')),
        imported => imported === 'effect' || imported === '@notrecode/kernel/operation' || isRelativeInto(imported, 'src/domain/', 'src/contracts/'),
      ),
    ).toEqual([])
  })

  it('keeps the server out of the views and the test helpers', () => {
    expect(
      violations(
        plugin.filter(file => file.startsWith('src/server/')),
        imported => !isRelativeInto(imported, 'src/views/', 'src/testing/', 'test/'),
      ),
    ).toEqual([])
  })

  it('keeps the island code off the server: a view reaches it through operations only', () => {
    expect(
      violations(
        plugin.filter(file => file.startsWith('src/views/')),
        imported => !isRelativeInto(imported, 'src/server/', 'src/testing/', 'src/views/testing/', 'test/'),
      ),
    ).toEqual([])
  })

  it('imports nothing from outside src/ in plugin code: a file there would load a second copy of effect beside the host', () => {
    expect(violations(plugin, imported => isPackage(imported) || imported.startsWith('src/'))).toEqual([])
  })

  it('reaches GitHub only through the strategy the server wires, and the network only through the fetch it hands the port', () => {
    const outsideGitHub = plugin.filter(file => file.startsWith('src/') && !file.startsWith('src/server/github/') && file !== 'src/server/pr-cockpit-server.ts')
    expect(violations(outsideGitHub, imported => !isRelativeInto(imported, 'src/server/github/'))).toEqual([])
    expect(
      plugin.filter(
        file => file !== 'src/server/pr-cockpit-server.ts' && /(?<![\w$.])fetch\(|globalThis\.fetch\(/u.test(readFileSync(`${root}${file}`, 'utf8')),
      ),
    ).toEqual([])
  })
})

describe('tests and references', () => {
  const everything = sourceFiles('{src,scripts,test,types}/**/*.ts')

  it('imports nothing from repos/: the vendored sources are reference only, the code imports the installed packages', () => {
    expect(violations(everything, imported => !imported.includes('repos/'))).toEqual([])
  })

  it('crosses real interfaces with faithful stand-ins, never module mocks', () => {
    expect(everything.filter(file => /\bvi(?:test)?\.(?:mock|doMock|hoisted)\(/u.test(readFileSync(`${root}${file}`, 'utf8')))).toEqual([])
  })
})

describe('operations', () => {
  it('exposes every prCockpit.* operation to PR Cockpit’s own views only, never as an agent or MCP tool', () => {
    const exposed = prCockpitViewExposures.map(exposure => exposure.operation)
    expect(prCockpitViewExposures.every(exposure => exposure._tag === 'View')).toBe(true)
    expect(exposed.toSorted()).toEqual(prCockpitOperations.map(operation => operation.id).toSorted())
    expect(new Set(exposed).size).toBe(exposed.length)
  })
})

const Features = Schema.Struct({
  plugin: Schema.Literal('pr-cockpit'),
  features: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      title: Schema.NonEmptyString,
      summary: Schema.NonEmptyString,
      surfaces: Schema.Array(Schema.NonEmptyString),
      operations: Schema.Array(Schema.String),
      proof: Schema.NonEmptyArray(
        Schema.Struct({ kind: Schema.Literals(['unit', 'scene', 'story', 'e2e']), file: Schema.String, test: Schema.NonEmptyString }),
      ),
    }),
  ),
})

describe('features.json', () => {
  const features = Schema.decodeUnknownSync(Features)(JSON.parse(readFileSync(`${root}features.json`, 'utf8')))

  it('names only operations the plugin defines', () => {
    const defined = new Set(prCockpitOperations.map(operation => operation.id))
    expect(features.features.flatMap(feature => feature.operations.filter(operation => !defined.has(operation)))).toEqual([])
  })

  it('proves each feature with a test that exists under that name', () => {
    const missing = features.features.flatMap(feature =>
      feature.proof.flatMap(proof => {
        if (!existsSync(`${root}${proof.file}`)) {
          return [`${feature.id}: ${proof.file} does not exist`]
        }
        const source = readFileSync(`${root}${proof.file}`, 'utf8')
        const written = [proof.test, proof.test.replaceAll("'", String.raw`\'`)]
        return written.some(title => source.includes(title)) ? [] : [`${feature.id}: no test "${proof.test}" in ${proof.file}`]
      }),
    )
    expect(missing).toEqual([])
  })
})
