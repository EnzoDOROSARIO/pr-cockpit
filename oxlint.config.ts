import cloudflare from '@cloudflare/oxlint-config'
import { recommended as effect } from '@effect/tsgo/oxlint-presets'
import { defineConfig } from 'oxlint'

/**
 * Cloudflare's shared preset and the Effect Language Service's recommended rules (`effecttsgo/*`), both type-aware on
 * the `oxlint-tsgolint` that `effect-tsgo patch --oxlint` (the `prepare` script) patches; plus YumCSS's static-extraction
 * rules. The editor's Effect LSP (tsconfig `plugins`) runs with `diagnostics: false`, so a finding is reported once, here.
 *
 * NOTREcode keeps its YumCSS rules in apps/web/README.md ("Styling a view") and enforces them in tests; here they are
 * lint rules:
 *
 * - "The extractor folds a call only when every argument is a literal or a constant of the same module: no spreads of
 *   imported objects, no computed keys", and the build fails if a call is left for the runtime: `no-spreads`,
 *   `no-dynamic-values`, `no-dynamic-keyframes`, `no-dynamic-carrier-fallback`.
 * - "Use tokens… a missing value is a new token in the preset, not a literal; `$raw` is for a one-off and stays visible
 *   in review": `prefer-typed-css-values` (a `$raw` value the preset types), `no-dollar-raw` as a warning.
 * - "Variants are maps of `css.class` results picked at render, not ternaries inside a call", and shared styles are
 *   joined class strings: `no-multiple-conditionals`, `no-redundant-cx`, `no-arbitrary-values`.
 */
export default defineConfig({
  extends: [cloudflare, effect],
  env: cloudflare.env,
  // `repos/` holds vendored read-only sources (scripts/vendored-repos.test.ts). Their own `.oxlintrc.json` files are never loaded: `node --run lint`
  // passes `--disable-nested-config`, and the editor sets `oxc.disableNestedConfig`.
  ignorePatterns: [...cloudflare.ignorePatterns, 'src/ui/**', 'src/node_modules/**', 'repos/**', 'eval/**'],
  jsPlugins: [{ name: 'yumcss-extraction', specifier: '@yumcss/lint-plugin' }],
  rules: {
    'no-console': 'error',
    'yumcss-extraction/no-spreads': 'error',
    'yumcss-extraction/no-dynamic-values': 'error',
    'yumcss-extraction/no-dynamic-keyframes': 'error',
    'yumcss-extraction/no-dynamic-carrier-fallback': 'error',
    'yumcss-extraction/prefer-typed-css-values': 'error',
    'yumcss-extraction/no-dollar-raw': 'warn',
    'yumcss-extraction/no-multiple-conditionals': 'error',
    'yumcss-extraction/no-redundant-cx': 'error',
    'yumcss-extraction/no-arbitrary-values': 'error',
  },
  overrides: [
    {
      // The views are Effect UI by design, and every `@effect/ui` API is marked experimental: the rule stays on elsewhere.
      // The stand-ins for the page's lent parts are Effect UI views too.
      files: ['src/views/**', 'test/notrecode-host/**'],
      rules: { 'effecttsgo/experimental-api-usage': 'off' },
    },
    {
      // `@effect/vitest` marks its whole test API (`it`, `it.effect`, `layer`) unstable; the tests move with it when it changes.
      files: ['**/*.test.ts'],
      rules: { 'effecttsgo/unstable-api-usage': 'off' },
    },
    {
      // `effect/process` is how NOTREcode lets a plugin spawn (`git`, `gh`; plugin-author guide §3), and Effect marks the
      // whole module unstable. Only the files that spawn, or fake spawning for tests, use it.
      files: [
        'src/server/process/**',
        'src/server/repositories/repositories.ts',
        'src/server/github/gh-auth-token.ts',
        'src/server/pr-cockpit-server.ts',
        'src/testing/scripted-child-process-spawner.ts',
      ],
      rules: { 'effecttsgo/unstable-api-usage': 'off' },
    },
    {
      // NOTREcode hands the plugin its `FileSystem`, which Effect marks unstable.
      files: ['src/pr-cockpit.plugin.ts'],
      rules: { 'effecttsgo/unstable-api-usage': 'off' },
    },
    {
      // `effect/sql` is the database API NOTREcode hands a plugin (`SqlClient` on its one SQLite database, plugin-author
      // guide), and Effect marks the whole module unstable. Only the link store, and the test SQL client and storage
      // stand-in that run it, use it.
      files: ['src/server/thread-links/thread-pull-request-link-store.ts', 'test/node-sqlite-sql-client.ts', 'test/notrecode-host/storage.ts'],
      rules: { 'effecttsgo/unstable-api-usage': 'off' },
    },
    {
      // The build script reports what it wrote, as a CLI does.
      files: ['scripts/**'],
      rules: { 'no-console': 'off' },
    },
  ],
})
