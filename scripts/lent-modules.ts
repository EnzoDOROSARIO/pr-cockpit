/**
 * What the NOTREcode page really lends a prebuilt island: the modules the island build leaves out and reads from the
 * page when the island loads (`globalThis.__notrecodeWebApi.load(specifier)`). One table for the build
 * (scripts/build-ui.ts), the tests' faithful stand-ins (vitest.config.ts) and the check of every built bundle
 * (scripts/lent-modules.test.ts), so a view cannot use what the page does not hand over and still pass.
 *
 * Copied from NOTREcode at `LENT_MODULES_STAMP` (`LentModules` in packages/web-plugin/src/shared-modules.ts), with one
 * correction: the page declares `@effect/ui` and `@effect/ui/html` lent whole (`'module'`), but its production build
 * tree-shakes each barrel down to the namespaces the page itself imports, so `load('@effect/ui')` answers no `Query`,
 * `Feature`, `Router`… (what the page served by that commit's `apps/web/dist` answers, called in the page once a prebuilt
 * island has loaded: `load('@effect/ui')` holds `Command`, `Component`, `Head`, `Mount`, `Subscription`, `UiSchema` and
 * `View` only, `load('@effect/ui/html')` `BrowserHost`, `Html`, `HtmlCommand`, `HtmlFiles` and `HtmlSubscription`). Those
 * two are listed here by the namespaces the page answers; the members of each are whole. When NOTREcode moves, update
 * this table from its `shared-modules.ts` and from what the served page's `load` answers, then the stamp.
 */

/** `'module'`: lent whole; otherwise lent by named export, each whole (`'all'`) or by member. */
export type Lends = 'module' | Readonly<Record<string, 'all' | ReadonlyArray<string>>>

/** The NOTREcode commit this table was copied from and checked against. */
export const LENT_MODULES_STAMP = '934f0d621'

/** What the page lends a prebuilt island, by specifier. */
export const LENT: Readonly<Record<string, Lends>> = {
  effect: {
    Duration: ['millis', 'seconds'],
    Effect: 'all',
    Option: 'all',
    Queue: ['offerUnsafe'],
    Redacted: 'all',
    Schema: 'all',
    Stream: ['callback', 'catch', 'catchCause', 'changes', 'debounce', 'empty', 'filter', 'make', 'map', 'mapEffect', 'merge', 'runForEach', 'unwrap'],
  },
  // Declared `'module'` by the page; what its built barrel answers (see above).
  '@effect/ui': { Command: 'all', Component: 'all', Head: 'all', Mount: 'all', Subscription: 'all', UiSchema: 'all', View: 'all' },
  '@effect/ui/html': { BrowserHost: 'all', Html: 'all', HtmlCommand: 'all', HtmlFiles: 'all', HtmlSubscription: 'all' },
  '@effect/ui-kit': { Dialog: 'all' },
  'effect/encoding': { Base64: 'all' },
  '@notrecode/kernel/operation': { defineOperation: 'all' },
  '@notrecode/runtime-contracts/page-commands': { PageCommands: 'all' },
  '@notrecode/runtime-contracts/redacted-string': { RedactedString: 'all' },
  '@notrecode/threads/contracts': { threadsWatch: 'all' },
  '@notrecode/threads/facts': { ThreadCounts: 'all', threadsCounts: 'all' },
  '@notrecode/threads/list-url': { ListUrl: 'all', ThreadFilter: 'all' },
  '@notrecode/threads/project-picker': { ProjectPicker: 'all' },
  '@notrecode/threads/projects': { byPlacement: 'all', projectsList: 'all', projectsMove: 'all' },
  '@notrecode/threads/thread-list-helpers': { ThreadRow: 'all' },
  '@notrecode/web-plugin': 'module',
  '@notrecode/web-plugin/button-classes': 'module',
  '@notrecode/web-plugin/client': 'module',
  '@notrecode/web-plugin/count-badge': { CountBadge: 'all' },
  '@notrecode/web-plugin/design': { classes: 'all', phoneTargets: 'all', truncate: 'all' },
  '@notrecode/web-plugin/dialog-chrome': { closeButton: 'all', dialogClasses: 'all' },
  '@notrecode/web-plugin/errors': 'module',
  '@notrecode/web-plugin/highlight': 'module',
  '@notrecode/web-plugin/highlight-tones': 'module',
  '@notrecode/web-plugin/icons': 'module',
  '@notrecode/web-plugin/page-sources': { pageTurns: 'all' },
  '@notrecode/web-plugin/panel': 'module',
  '@notrecode/web-plugin/select-field': 'module',
  '@notrecode/web-plugin/switch': { switchControl: 'all' },
  '@notrecode/web-plugin/viewer': { viewer: 'all' },
}

/** The global the page's loaders sit on while a prebuilt island loads (`LentModules.global`). */
export const LENT_GLOBAL = '__notrecodeWebApi'

/** Whether the page lends anything of `specifier`. */
export const isLent = (specifier: string): boolean => Object.hasOwn(LENT, specifier)

/**
 * What of `names` the page does not lend from `specifier`: each name it lends no export of, as `name from specifier`.
 * Members of a namespace lent by member are checked where the source still names them (scripts/build-ui.ts).
 */
export const unlentNames = (specifier: string, names: ReadonlyArray<string>): ReadonlyArray<string> => {
  const lends = LENT[specifier]
  if (lends === undefined) {
    return names.map(name => `${name} from ${specifier}`)
  }
  return lends === 'module' ? [] : names.flatMap(name => (Object.hasOwn(lends, name) ? [] : [`${name} from ${specifier}`]))
}

/**
 * What to do instead, in every message that refuses an unlent import: the build's, the tests' (vitest.config.ts) and
 * the bundle check's. A view cannot use `Query`, `Stream.tick` or any other unlent name, however the Effect UI docs show it.
 */
export const UNLENT_HINT = [
  'A view reads the server with a Command that answers a RemoteAnswer into its Model (src/views/queries/),',
  'reads again with readAgainEvery (src/views/queries/read-again-every.ts) and on refetch signals; there is no Query.',
  'Use only what LENT in scripts/lent-modules.ts lists.',
].join(' ')

/** Packages whose second copy would split the page's runtime: an island never bundles them. */
export const PAGE_OWNED = /^(?:effect|@effect\/ui)(?:\/|$)/u

/** One static import with its clause and specifier, type-only imports aside. */
export const IMPORT_CLAUSE = /\bimport\s+(?!type\b)([^;]*?)\s*from\s*["']([^"']+)["']/gu

/** What one module imports that the page does not lend: a page-owned module, a name or a member it does not lend. */
export const unlent = (code: string): ReadonlyArray<string> =>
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
