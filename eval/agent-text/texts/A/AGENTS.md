# pr-cockpit

A NOTREcode plugin built with Effect, Effect UI and YumCSS. `node --run check` must pass before you are done: it runs
the formatter, lint, typecheck, island build and tests, and the tests enforce this repository's rules.

- `src/` is the folder NOTREcode loads. The views in `src/views/` are built into `src/ui/` (output only); NOTREcode
  writes `src/node_modules/` (leave it alone).
- The views run on what the NOTREcode page lends (`LENT` in `scripts/lent-modules.ts`): there is no `Query`. A view reads
  the server through a Command into a `RemoteAnswer` (`src/views/queries/`).
- README.md, "Constraints the code cannot show", holds the design decisions no check enforces: read it before changing
  pull request actions, forge reads or what a view shows.

## Vendored references

`repos/effect/` (Effect, `effect@4.1.7`) and `repos/effect-ui/` (Effect UI, `4d6d7ec`) are read-only copies of the exact
versions `package.json` installs. Trust them over memory.

- When writing Effect code, read @repos/effect/LLMS.md first, then inspect `repos/effect/` for idiomatic usage, the
  source of an API and its tests.
- When writing Effect UI code (`@effect/ui`, `@effect/ui/html`), read @repos/effect-ui/LLMS.md first, then
  `repos/effect-ui/packages/` and `repos/effect-ui/examples/`.
