/**
 * Builds PR Cockpit's Effect UI islands from `src/views/` into `src/ui/`: `<name>.js` is the island module NOTREcode
 * loads (`UiSource.Island` `path`) and `<name>.css` its YumCSS atoms (`style`). `src/ui/` holds build output only: it is
 * the `ui/` folder beside the plugin entry that `serveUiFolder` serves and NOTREcode's closure versioning watches.
 *
 * This is the same build as NOTREcode's `buildIslands` (`apps/web/src/island-build.ts` at 5996f265b), which a plugin
 * kept outside the NOTREcode repository cannot import (it is a private workspace package):
 *
 * 1. What the page lends (`effect`, `@effect/ui`, `@notrecode/web-plugin`… listed in `LENT`, scripts/lent-modules.ts,
 *    as the page really answers it) stays out of the bundle and is read from the page when the island loads, so the
 *    island runs on the page's own Effect, Schema classes, `KernelClient` and `IslandParams`. The build refuses a source
 *    that imports anything else of a lent module, and a bundle that would read from the page a name it does not lend.
 * 2. Every `css.class()` call is folded into class names by `yumcssExtractVite`; the sheet keeps only the island's atoms,
 *    so the page's `:root` tokens (and the theme the person picked) win.
 * 3. Everything else the view imports is bundled into the one file: a module imported from `data:` has no siblings.
 *
 * `node scripts/build-ui.ts` builds once; `--watch` rebuilds on save.
 */
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import type { Plugin } from 'vite'
import { yumcssExtractVite } from 'yumcss/vite'
import { css } from '../src/views/design/css.ts'
import { isLent, LENT, LENT_GLOBAL } from './lent-modules.ts'

/** One island: the view module (default-exporting `{ component, events }`) and the name of its files under `ui/`. */
interface IslandEntry {
  readonly entry: string
  readonly name: string
}

const ISLANDS: ReadonlyArray<IslandEntry> = [
  { entry: 'src/views/pull-requests/pull-request-list-panel.ts', name: 'pull-request-list' },
  { entry: 'src/views/pull-request-detail/pull-request-detail-panel.ts', name: 'pull-request-detail' },
  { entry: 'src/views/thread-pull-requests/thread-pull-requests-panel.ts', name: 'thread-pull-requests' },
  // One per thread list row: it imports the badge feed, the badge Schema and the state glyphs, nothing of the panels.
  { entry: 'src/views/thread-pull-request-badge/thread-pull-request-badge.ts', name: 'thread-pull-request-badge' },
]

/** Packages whose second copy would split the page's runtime: an island never bundles them. */
const PAGE_OWNED = /^(?:effect|@effect\/ui)(?:\/|$)/u

const ENTRY_PREFIX = '\0pr-cockpit-island:'

/** The bindings of one rendered import clause, as a destructuring pattern: `{ a, b as c }` → `{ a, b: c }`. */
const pattern = (named: string) =>
  `{${named
    .split(',')
    .map(binding => binding.trim())
    .filter(binding => binding !== '')
    .map(binding => binding.replace(/^(\S+)\s+as\s+(\S+)$/u, '$1: $2'))
    .join(', ')}}`

const load = (specifier: string) => `(await globalThis.${LENT_GLOBAL}.load(${specifier}))`

/** Turns the bundle's imports of lent modules into reads from the page: named, namespace, default and bare clauses. */
const rewriteLentImports = (code: string): string =>
  code
    .replaceAll(/\bimport\s*\*\s*as\s+([\w$]+)\s*from\s*(["'][^"']+["'])\s*;?/gu, (all, name: string, specifier: string) =>
      isLent(specifier.slice(1, -1)) ? `const ${name} = ${load(specifier)};` : all,
    )
    .replaceAll(/\bimport\s*([\w$]+)\s*,\s*\{([^}]*)\}\s*from\s*(["'][^"']+["'])\s*;?/gu, (all, name: string, named: string, specifier: string) =>
      isLent(specifier.slice(1, -1))
        ? `const { default: ${name}, ...${name}$named } = ${load(specifier)}; const ${pattern(named)} = { ...${name}$named };`
        : all,
    )
    .replaceAll(/\bimport\s*\{([^}]*)\}\s*from\s*(["'][^"']+["'])\s*;?/gu, (all, named: string, specifier: string) =>
      isLent(specifier.slice(1, -1)) ? `const ${pattern(named)} = ${load(specifier)};` : all,
    )
    .replaceAll(/\bimport\s+([\w$]+)\s+from\s*(["'][^"']+["'])\s*;?/gu, (all, name: string, specifier: string) =>
      isLent(specifier.slice(1, -1)) ? `const ${name} = ${load(specifier)}.default;` : all,
    )
    .replaceAll(/\bimport\s*(["'][^"']+["'])\s*;?/gu, (all, specifier: string) => (isLent(specifier.slice(1, -1)) ? `${load(specifier)};` : all))
    .replaceAll(/\bimport\s*\(\s*(["'][^"']+["'])\s*\)/gu, (all, specifier: string) =>
      isLent(specifier.slice(1, -1)) ? `globalThis.${LENT_GLOBAL}.load(${specifier})` : all,
    )

/** One static import with its clause and specifier, type-only imports aside. */
const IMPORT_CLAUSE = /\bimport\s+(?!type\b)([^;]*?)\s*from\s*["']([^"']+)["']/gu

/** What one module imports that the page does not lend: a page-owned module, a name or a member it does not lend. */
const unlent = (code: string): ReadonlyArray<string> =>
  [...code.matchAll(IMPORT_CLAUSE)].flatMap(match => {
    const clause = match[1] ?? ''
    const specifier = match[2] ?? ''
    const lends = LENT[specifier]
    if (lends === undefined) {
      return PAGE_OWNED.test(specifier) ? [specifier] : []
    }
    if (lends === 'module') {
      return []
    }
    if (/^\s*(?:\*|[\w$]+\s*(?:,|$))/u.test(clause)) {
      return [`${specifier} (whole)`]
    }
    const named = /\{([^}]*)\}/u.exec(clause)?.[1] ?? ''
    return named
      .split(',')
      .map(binding => binding.trim())
      .filter(binding => binding !== '' && !binding.startsWith('type '))
      .flatMap(binding => {
        const [name = '', local = name] = binding.split(/\s+as\s+/u)
        const members = lends[name]
        if (members === undefined) {
          return [`${name} from ${specifier}`]
        }
        if (members === 'all') {
          return []
        }
        const used = [...code.matchAll(new RegExp(`(?<![\\w$.])${local.replace('$', String.raw`\$`)}\\.([A-Za-z_$][\\w$]*)`, 'gu'))].map(use => use[1] ?? '')
        return [...new Set(used)].flatMap(member => (members.includes(member) ? [] : [`${name}.${member} from ${specifier}`]))
      })
  })

/** How many imports of a lent module `code` holds, however they are written: what `unlent` must have read, all of them. */
const lentImportCount = (code: string): number => [...code.matchAll(/\bfrom\s*["']([^"']+)["']/gu)].filter(match => isLent(match[1] ?? '')).length

/**
 * Keeps the lent modules out of the bundle, refuses what the page does not lend, and reads them from the page:
 *
 * - a page-owned module the page does not lend (`effect/Stream`, `@effect/ui/Query`) is refused wherever it is
 *   imported, `node_modules` included: bundling it would run a second copy beside the page's;
 * - each source is checked as it is transformed, names and members (`Stream.tick`) included;
 * - the rendered chunk, before it is minified, is checked again the same way, so nothing bundled reads from the page a
 *   name or a member the page does not lend; a chunk whose lent imports cannot all be read is refused too.
 */
const lendFromPage = (): Plugin => ({
  name: 'pr-cockpit-island-lend',
  enforce: 'pre',
  resolveId(source, importer) {
    if (isLent(source)) {
      return { id: source, external: true }
    }
    if (PAGE_OWNED.test(source)) {
      this.error(`${importer ?? 'the island'} imports ${source}, which the NOTREcode page does not lend: bundling it would run a second copy beside the page's`)
    }
    return null
  },
  transform(code, id) {
    if (id.includes('/node_modules/')) {
      return null
    }
    const refused = unlent(code)
    if (refused.length > 0) {
      this.error(
        `${id} imports ${refused.join(', ')}, which the NOTREcode page does not lend to plugin islands: use what LENT in scripts/lent-modules.ts lists`,
      )
    }
    return null
  },
  renderChunk(code, chunk) {
    const read = [...code.matchAll(IMPORT_CLAUSE)].filter(match => isLent(match[2] ?? '')).length
    if (read !== lentImportCount(code)) {
      this.error(`${chunk.fileName}: ${lentImportCount(code) - read} of its imports of lent modules could not be read, so they cannot be checked`)
    }
    const refused = unlent(code)
    if (refused.length > 0) {
      this.error(
        `${chunk.fileName} would read ${refused.join(', ')} from the NOTREcode page, which does not lend it to plugin islands (LENT in scripts/lent-modules.ts)`,
      )
    }
    return { code: rewriteLentImports(code), map: null }
  },
})

/** An atom rule: a class selector, alone or inside an at-rule (`@media (…){.x{…}}`). */
const ATOM_RULE = /^(?:@(?:media|supports|container)[^{]*\{)?\./u

/** Keeps the island's own atoms: the preset's `:root` tokens and globals are the page's, and must not override them. */
const atomsOnly = (): Plugin => ({
  name: 'pr-cockpit-island-atoms',
  enforce: 'post',
  generateBundle: {
    order: 'post',
    handler: (_options, bundle) => {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'asset' || !output.fileName.endsWith('.css')) {
          continue
        }
        const text = typeof output.source === 'string' ? output.source : new TextDecoder().decode(output.source)
        output.source = `${text
          .split('\n')
          .filter(line => ATOM_RULE.test(line))
          .join('\n')}\n`
      }
    },
  },
})

/** The island's entry: its view, and the atomic stylesheet of every `css()` call the build reached. */
const islandEntry = (island: IslandEntry, file: string): Plugin => ({
  name: 'pr-cockpit-island-entry',
  enforce: 'pre',
  resolveId: source => (source === `${ENTRY_PREFIX}${island.name}` ? source : null),
  load: id => (id === `${ENTRY_PREFIX}${island.name}` ? `import 'yumcss:css'\nexport { default } from ${JSON.stringify(file)}\n` : null),
})

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = `${root}src/ui`
const watch = process.argv.includes('--watch')

for (const island of ISLANDS) {
  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    mode: 'production',
    plugins: [
      lendFromPage(),
      islandEntry(island, `${root}${island.entry}`),
      yumcssExtractVite(css, { root, include: [/\/src\//], exclude: [/\/repos\//] }),
      atomsOnly(),
    ],
    build: {
      outDir,
      emptyOutDir: false,
      cssCodeSplit: false,
      copyPublicDir: false,
      watch: watch ? {} : null,
      rolldownOptions: {
        input: { [island.name]: `${ENTRY_PREFIX}${island.name}` },
        preserveEntrySignatures: 'strict',
        // Every `css.class()` call is folded, so the preset is dead code: its builders are marked pure in
        // src/views/design/preset.ts, and reading a token group has no side effect to keep.
        treeshake: { propertyReadSideEffects: false },
        output: { format: 'es', entryFileNames: '[name].js', assetFileNames: `${island.name}[extname]`, codeSplitting: false },
      },
    },
  })
  if (!watch) {
    process.stdout.write(`built src/ui/${island.name}.js and src/ui/${island.name}.css\n`)
  }
}
