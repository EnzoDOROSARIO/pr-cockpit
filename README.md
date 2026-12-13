# pr-cockpit

A [NOTREcode](https://github.com/astahmer/NOTREcode) plugin: an [Effect UI](https://github.com/Effect-TS/ui) view styled
with [YumCSS](https://github.com/astahmer/yumcss). For now it adds one panel, **PR Cockpit**, that says "Hello Chef !".

## Layout

| Path                        | What it is                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/ui/hello-chef.ts`      | The view: an Effect UI component, default-exporting `{ component, events }` (NOTREcode's `IslandModule`)        |
| `src/ui/design/`            | The YumCSS preset (NOTREcode's `--notre-*` styling contract as tokens) and the one `css` instance               |
| `scripts/build-ui.ts`       | Builds each view into `plugin/ui/<name>.js` + `.css`, the way NOTREcode's own `buildIslands` does               |
| `plugin/`                   | What NOTREcode loads: `pr-cockpit.plugin.ts` (declares the panel, serves `ui/`), `notrecode.plugin.json`, `ui/` |
| `types/notrecode-host.d.ts` | Types for the NOTREcode modules the plugin file imports; the installation provides them at runtime, not npm     |

The view runs on the page's own Effect, `@effect/ui` and Schema: the build leaves them out and reads them from the page
when the island loads. Every `css.class()` call is folded into class names at build time and the sheet keeps only the
atoms, which read the page's `var(--notre-…)`, so the panel follows NOTREcode's theme and dark mode.

## Scripts

```sh
pnpm install
node --run build       # src/ui → plugin/ui
node --run dev         # the same, rebuilding on save
node --run typecheck
node --run lint        # oxlint: @cloudflare/oxlint-config + Effect's recommended rules + @yumcss/lint-plugin
node --run fmt         # oxfmt, NOTREcode's config
node --run check       # fmt:check, lint, typecheck, build
```

## Vendored references

`repos/effect` (tag `effect@4.1.7`) and `repos/effect-ui` (commit `4d6d7ec`) are `git subtree --squash` copies of the
exact versions installed, kept as read-only reference for coding agents
([why](https://effect.website/blog/the-one-weird-git-trick-that-makes-coding-agents-more-effect-ive)). AGENTS.md tells
agents how to use them and how to update them together with `package.json`. Every tool here ignores `repos/`, and VS
Code hides it from search, the file tree and auto-imports.

## Effect Language Service

[`@effect/tsgo`](https://effect.website/docs/v4/getting-started/devtools) adds Effect's diagnostics, quick fixes,
hovers and completions to TypeScript 7 and to oxlint. The `prepare` script (`effect-tsgo patch --oxlint`) patches the
installed `typescript`, `oxlint` and `oxlint-tsgolint` after every `pnpm install`; `tsc --version` then reads
`7.0.2+effect-tsgo.<version>`.

- **Lint:** `oxlint.config.ts` extends Effect's `recommended` preset (`effecttsgo/*` rules). Its type-aware rules, and
  Cloudflare's, run on the patched `oxlint-tsgolint`.
- **Editor:** `tsconfig.json` loads the plugin (`@effect/language-service`) with `diagnostics: false`, so a finding is
  reported once, by oxlint. In VS Code or Cursor, `.vscode/settings.json` points the TypeScript extension at the
  workspace's patched TypeScript 7; install the recommended Oxc extension to see the lint findings, Effect's included,
  as you type. Other editors: `npx effect-tsgo setup --nvim` (or `--emacs`) prints their setup.
- **Versions move together:** `@effect/tsgo` patches only the versions it lists (0.77.1: TypeScript 7.0.2, oxlint
  1.96–1.97, oxlint-tsgolint 7.0.2009). Bump `@effect/tsgo` with them, or the patch step fails.

## Try it in NOTREcode

The `plugin/` folder is a plugin directory: a `*.plugin.ts` file there loads in-process as a "hot" plugin, which a
prebuilt Effect UI island needs.

```sh
node --run build
notre config set plugins.directories '["/Users/enzodorosario/oss/pr-cockpit/plugin"]'
notre plugins list pr-cockpit      # ● pr-cockpit  hot  0.1.0+…  enabled
```

A running `notre serve` or web app applies the setting without a restart. In the web UI, open the palette (⌘K), type
**PR Cockpit**, press Enter. The panel opens as a tab, and you can also open it from a group's "+" menu.

While developing, keep `node --run dev` running and reload the page after a save: `ui.module` reads `plugin/ui/` from
disk each time, so the new build shows up without reloading the plugin. A change to `plugin/pr-cockpit.plugin.ts`
(another panel, an operation) reloads the plugin on save.

To stop loading it: `notre config unset plugins.directories` (or remove the path from the list).

To share it later, `notre plugins install <dir | github:…>` reads `plugin/notrecode.plugin.json`. Two things to know:
`plugin/ui/` is gitignored, so a git install needs the built files committed or a release step. An installed plugin
also runs isolated unless it is granted `trusted` (`--grant trusted`), and an isolated plugin can only show `Frame`
views, not islands.

NOTREcode writes shims for its own modules into `plugin/node_modules/` when it loads the plugin. Leave them alone:
they are how `@notrecode/kernel` and `effect` resolve to the host's copies.
