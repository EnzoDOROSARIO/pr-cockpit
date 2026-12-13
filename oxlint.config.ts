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
  // `repos/` holds vendored read-only sources (AGENTS.md). Their own `.oxlintrc.json` files are never loaded: `node --run lint`
  // passes `--disable-nested-config`, and the editor sets `oxc.disableNestedConfig`.
  ignorePatterns: [...cloudflare.ignorePatterns, 'plugin/ui/**', 'plugin/node_modules/**', 'repos/**'],
  jsPlugins: [{ name: 'yumcss-extraction', specifier: '@yumcss/lint-plugin' }],
  rules: {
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
      files: ['src/ui/**'],
      rules: { 'effecttsgo/experimental-api-usage': 'off' },
    },
    {
      // The build script reports what it wrote, as a CLI does.
      files: ['scripts/**'],
      rules: { 'no-console': 'off' },
    },
  ],
})
