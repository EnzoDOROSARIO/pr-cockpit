import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { LENT, unlent, UNLENT_HINT } from './scripts/lent-modules.ts'

const root = fileURLToPath(new URL('.', import.meta.url))
/** The folder NOTREcode loads (`plugins.directories`): it writes its shims into `src/node_modules/`. */
const pluginDirectory = `${root}src/`

/**
 * `effect` and its subpaths: the ones NOTREcode lends a plugin file (`effect`, `effect/process`, `effect/encoding`,
 * `effect/sql`; `packages/runtime/src/plugin-api-modules.ts`) and the test-only ones the shim does not export
 * (`effect/testing`), plus the lent `@effect/platform-node/NodeSocket`.
 */
const EFFECT_MODULES = /^(?:effect(?:\/.+)?|@effect\/platform-node\/NodeSocket)$/u

/**
 * Test stand-ins for the NOTREcode modules a tested file imports: the kernel's `defineOperation` the contracts use, the
 * storage helpers' `migrate` the thread link store runs, and what the page lends the views (`LENT` in scripts/build-ui.ts) that they import. The plugin entry, which imports the
 * rest, is not tested here.
 */
const HOST_MODULE_STAND_INS: Readonly<Record<string, string>> = {
  '@notrecode/kernel/operation': `${root}test/notrecode-host/kernel-operation.ts`,
  '@notrecode/storage': `${root}test/notrecode-host/storage.ts`,
  '@notrecode/threads/projects': `${root}test/notrecode-host/threads-projects.ts`,
  '@notrecode/web-plugin': `${root}test/notrecode-host/web-plugin.ts`,
  '@notrecode/web-plugin/button-classes': `${root}test/notrecode-host/web-plugin-button-classes.ts`,
  '@notrecode/web-plugin/client': `${root}test/notrecode-host/web-plugin-client.ts`,
  '@notrecode/web-plugin/design': `${root}test/notrecode-host/web-plugin-design.ts`,
  '@notrecode/web-plugin/dialog-chrome': `${root}test/notrecode-host/web-plugin-dialog-chrome.ts`,
  '@notrecode/web-plugin/errors': `${root}test/notrecode-host/web-plugin-errors.ts`,
  '@notrecode/web-plugin/highlight': `${root}test/notrecode-host/web-plugin-highlight.ts`,
  '@notrecode/web-plugin/highlight-tones': `${root}test/notrecode-host/web-plugin-highlight-tones.ts`,
  '@notrecode/web-plugin/icons': `${root}test/notrecode-host/web-plugin-icons.ts`,
  '@notrecode/web-plugin/panel': `${root}test/notrecode-host/web-plugin-panel.ts`,
  '@notrecode/web-plugin/select-field': `${root}test/notrecode-host/web-plugin-select-field.ts`,
}

/**
 * Runs `src/**` under plain vitest, outside NOTREcode. Inside `src/`, a bare `effect` import resolves to the shim
 * NOTREcode writes into `src/node_modules/` once it has loaded the plugin (it re-exports the host's copy and throws
 * anywhere else), so this resolves every `effect` entry point from the repository root instead: the same
 * `effect@4.1.7` that `@effect/vitest`, `@effect/ui` and the typecheck use. Each NOTREcode module a tested file imports resolves to its
 * stand-in under test/notrecode-host/. Any other `@notrecode/*` import fails loudly: give it a stand-in first.
 */
/**
 * The third-party modules the page lends the views (`effect`, `@effect/ui`, `@effect/ui/html`, `@effect/ui-kit`…): a
 * view sees only what the page hands over, as `LENT` in scripts/lent-modules.ts lists it.
 */
const LENT_PACKAGES = new Set(Object.keys(LENT).filter(specifier => !specifier.startsWith('@notrecode/')))

/** The prefix of the stand-in of a lent package: `pr-cockpit-lent:@effect/ui`. A test may import one by that name. */
const LENT_STAND_IN = 'pr-cockpit-lent:'

/**
 * Whether `importer` is a file a built island runs: a view module (not a test, not a test kernel) or a domain or
 * contract module the views import. Its lent packages resolve to stand-ins of what the page lends.
 */
const runsInAnIsland = (importer: string | undefined): boolean =>
  importer !== undefined &&
  !importer.endsWith('.test.ts') &&
  ((importer.startsWith(`${root}src/views/`) && !importer.startsWith(`${root}src/views/testing/`)) ||
    importer.startsWith(`${root}src/domain/`) ||
    importer.startsWith(`${root}src/contracts/`))

/**
 * Resolves each lent package a view imports to a stand-in that exports only what the page lends: whole namespaces, and
 * a namespace lent by member as an object of those members (`Stream.tick` is `undefined`, as in the page). A view that
 * reads what the page does not lend fails its tests the way it fails in the page, instead of passing on the full
 * package (`Query` from `@effect/ui` did).
 */
const lentPackagesForViews = (): Plugin => ({
  name: 'pr-cockpit-lent-packages-for-views',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source.startsWith(LENT_STAND_IN)) {
      return `\0${source}`
    }
    return LENT_PACKAGES.has(source) && runsInAnIsland(importer) ? `\0${LENT_STAND_IN}${source}` : null
  },
  transform(code, id) {
    if (!runsInAnIsland(id)) {
      return null
    }
    const refused = unlent(code)
    if (refused.length > 0) {
      this.error(`${id} imports ${refused.join(', ')}, which the NOTREcode page does not lend to plugin islands. ${UNLENT_HINT}`)
    }
    return null
  },
  async load(id) {
    if (!id.startsWith(`\0${LENT_STAND_IN}`)) {
      return null
    }
    const specifier = id.slice(`\0${LENT_STAND_IN}`.length)
    const lends = LENT[specifier]
    const real = await this.resolve(specifier, `${root}vitest.config.ts`, { skipSelf: true })
    if (lends === undefined || real === null) {
      return this.error(`No lent package ${specifier}: LENT in scripts/lent-modules.ts lists what the page lends`)
    }
    if (lends === 'module') {
      return `export * from ${JSON.stringify(real.id)}\n`
    }
    const exports = Object.entries(lends).map(([name, members]) =>
      members === 'all'
        ? `export const ${name} = real.${name}\n`
        : `export const ${name} = { ${members.map(member => `${member}: real.${name}.${member}`).join(', ')} }\n`,
    )
    return `import * as real from ${JSON.stringify(real.id)}\n${exports.join('')}`
  },
})

const hostModulesForTests = (): Plugin => ({
  name: 'pr-cockpit-host-modules-for-tests',
  enforce: 'pre',
  async resolveId(source, importer) {
    const standIn = HOST_MODULE_STAND_INS[source]
    if (standIn !== undefined) {
      return standIn
    }
    if (source.startsWith('@notrecode/')) {
      this.error(`Host module ${source} has no test stand-in: add one under test/notrecode-host/ and map it in vitest.config.ts`)
    }
    if (importer?.startsWith(pluginDirectory) === true && EFFECT_MODULES.test(source)) {
      return this.resolve(source, `${root}vitest.config.ts`, { skipSelf: true })
    }
    return null
  },
})

export default defineConfig({
  plugins: [lentPackagesForViews(), hostModulesForTests()],
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['test/no-network.ts'],
    exclude: ['**/node_modules/**', 'repos/**'],
  },
})
