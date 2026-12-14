# pr-cockpit

A [NOTREcode](https://github.com/astahmer/NOTREcode) plugin: a PR dashboard for the repositories of your NOTREcode
projects, with [Effect UI](https://github.com/Effect-TS/ui) views styled with [YumCSS](https://github.com/astahmer/yumcss).
It adds three panels: **Pull requests**, every pull request in your projects' repositories, grouped by involvement,
filtered, sorted by merge readiness and searchable, opened from a left-rail button whose pill counts the pull requests
awaiting your review; **Pull request**, one pull request in full, opened beside the list; and **Linked pull requests**,
the pull requests of one NOTREcode thread (found from its branch or linked by you), opened from every thread header. A
badge on each thread list row shows the thread's current pull request. Both pull request panels offer its next action:
**Ready for review**, **Merge** (after a confirmation, pinned to the commits you saw), and **Fix checks** or **Resolve
conflicts**, which put a prepared prompt into a linked thread's message box for you to review and send.

`features.json` lists every feature with the operations it uses and the tests that prove it.

## Requirements

- **A `gh` login** (`gh auth login`). The token is read with `gh auth token --hostname <host>`, kept in memory only,
  never logged or written. Without it the panels show what to run.
- **`git`**, to read each project's `origin` remote.
- **Hot reload of the server code** needs `notre config set plugins.imports closure`; with the default (`file`),
  NOTREcode reloads `src/pr-cockpit.plugin.ts` alone.

## Constraints the code cannot show

- **`src/` is the plugin directory.** NOTREcode loads only the `*.plugin.ts` files directly inside a directory of
  `plugins.directories`, writes `src/node_modules/` shims so `effect` and `@notrecode/*` resolve to the host's copies
  (leave them alone), and versions a plugin by its import graph plus the `ui/` folder beside the entry. So the entry is
  `src/pr-cockpit.plugin.ts`, the views' source is `src/views/` and their bundles are `src/ui/` (build output only).
- **Views run on what the NOTREcode page lends** (`LENT` in `scripts/lent-modules.ts`): the page's own Effect, Schema
  and part of `@effect/ui`, without `Query`. A view reads the server through a Command into a `RemoteAnswer` in its
  Model, and reads again on a timer (`readAgainEvery`, skipped while the page is hidden), on refetch signals and on
  focus. The YumCSS atoms read the page's `var(--notre-…)` tokens, so the panels follow NOTREcode's theme.
- **Only a person acts.** Every `prCockpit.*` operation is exposed to PR Cockpit's views only, `runAction` included: an
  agent cannot merge through PR Cockpit.
- **Actions are safe to retry and never retried.** A merge sends the head commit the person saw (`expectedHeadSha`)
  and the forge refuses it when the head moved. An action already done (a draft already ready, a merge already landed
  at that head) answers `Done`, so a Retry after a lost answer is safe; a mutation is never retried by the server, and
  an answer lost to the network says the action may have happened. A new action is one more case of `PullRequestAction`
  (`src/domain/pull-request-action.ts`), gated by the `ForgeAction` of the same name: callers do not change.
- **Tests never run a mutation.** GitHub's mutation and input names were checked by introspection; the strategy's tests
  replay GraphQL answers shaped as GitHub sends them (`makeReplayingGitHubPort`, recorded with `gh api graphql`).
- **Forge content is text.** A description shows as plain text with its links, never as forge HTML, and authors show as
  their initial: the page's content security policy (`img-src 'self' data: blob:`) refuses forge images.
- **Hand-overs send nothing.** Fix checks and Resolve conflicts emit `thread.open` then `composer.type` with a prompt
  built by a pure function (`src/views/pull-request-actions/thread-handoff.ts`); the person reads and sends it.
- **Views are tested as Effect UI recommends:** logic as `Story`s (`*.story.test.ts`), rendering as `Scene`s
  (`*.scene.test.ts`, by role and accessible name), reads through `makeFakeKernelClient`, which sends every value as
  JSON through the operation's Schemas to the real server over in-memory forges.

## Try it in NOTREcode

```sh
node --run build
notre config set plugins.directories '["/Users/enzodorosario/oss/pr-cockpit/src"]'
notre plugins list pr-cockpit      # ● pr-cockpit  hot  0.1.0+…  enabled
```

A running `notre serve` applies the setting without a restart. If the plugin fails to load, `notre plugins history`
shows the rejection; once fixed, restart `notre serve` to load it. In the web UI, press **Pull requests** in the left
rail, or run **Open pull requests** from the palette (⌘K).

While developing, keep `node --run dev` running: with `plugins.imports` set to `closure` a rebuilt island reloads the
plugin and open panels load the new bundle (with `file`, reload the page). That setting applies when `notre serve`
restarts. To stop loading it: `notre config unset plugins.directories`.

To share it, `notre plugins install <dir | github:…>` reads `notrecode.plugin.json`. `src/ui/` is gitignored, so a git
install needs the built files committed or a release step, and an installed plugin shows islands only when granted
`trusted` (`--grant trusted`).

## Editor

`@effect/tsgo` patches `typescript`, `oxlint` and `oxlint-tsgolint` on `pnpm install` (`prepare`), so `oxlint` reports
Effect's diagnostics. In VS Code or Cursor, `.vscode/settings.json` selects the workspace's patched TypeScript 7;
install the Oxc extension to see lint findings as you type. Other editors: `npx effect-tsgo setup --nvim` (or `--emacs`).
`@effect/tsgo` patches only the versions it lists: bump it with `typescript`, `oxlint` and `oxlint-tsgolint`.
