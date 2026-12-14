# pr-cockpit

A NOTREcode plugin: Effect UI views styled with YumCSS. All source is under `src/`, the folder NOTREcode loads; the views
in `src/views/` are built into `src/ui/` (see README.md).

## Vendored Repositories

This project vendors external repositories under @repos/, as `git subtree --squash` copies pinned to the versions
`package.json` installs:

| Path              | Source                              | Pinned at                                       |
| ----------------- | ----------------------------------- | ----------------------------------------------- |
| @repos/effect/    | https://github.com/Effect-TS/effect | tag `effect@4.1.7` (`effect` in package.json)   |
| @repos/effect-ui/ | https://github.com/Effect-TS/ui     | commit `4d6d7ec` (`@effect/ui` in package.json) |

- Use vendored repositories as read-only reference material when working with related libraries.
- Do not edit files under @repos/ unless explicitly asked.
- Do not import from @repos/: application code keeps importing from the normal package dependencies.
- When writing Effect code, read @repos/effect/LLMS.md first, then inspect @repos/effect/ for examples of idiomatic
  usage, the source of an API and its tests.
- When writing Effect UI code (`@effect/ui`, `@effect/ui/html`), read @repos/effect-ui/LLMS.md first, then
  @repos/effect-ui/packages/ and @repos/effect-ui/examples/.
- Trust the vendored source over memory: it is the exact version this project runs.

## Updating a vendored repository

Move a subtree only together with the dependency it mirrors, so the reference and the installed package stay the same
version: bump `package.json`, then pull the matching ref (one squashed commit each), and update the table above.

```sh
git subtree pull --prefix=repos/effect https://github.com/Effect-TS/effect.git effect@<version> --squash
git subtree pull --prefix=repos/effect-ui https://github.com/Effect-TS/ui.git <sha> --squash
```

## Checks

`node --run check` runs oxfmt, oxlint (Cloudflare, Effect and YumCSS rules), the typecheck and the island build. Every
tool ignores `repos/`.
