# pr-cockpit

A [NOTREcode](https://github.com/astahmer/NOTREcode) plugin: a PR dashboard for the repositories of your NOTREcode
projects, with [Effect UI](https://github.com/Effect-TS/ui) views styled with [YumCSS](https://github.com/astahmer/yumcss).
It adds three panels: **Pull requests**, every pull request in your projects' repositories, grouped by involvement,
filtered (by projects, author and labels among others), searchable and sorted by merge readiness, by what is blocked on you, by
date or by size, with those settings saved under a name as **Views** if you wish and the last ones used found again at the next opening, opened from a left-rail button whose pill counts the pull requests awaiting your review;
**Pull request**, one pull request in full, with the diff of every file it changes, opened beside the list; and **Linked pull requests**,
the pull requests of one NOTREcode thread (found from its branch or linked by you), opened from every thread header. A
badge on each thread list row shows the thread's current pull request. Both pull request panels offer its next action:
**Ready for review**, **Merge** (after a confirmation, pinned to the commits you saw), and **Fix checks** or **Resolve
conflicts**, which put a prepared prompt into a linked thread's message box for you to review and send. The
**Pull request** panel also starts a new thread on an open pull request's branch, in a workspace of its own.

The **Pull request** panel is also where you review: read and answer the conversation, resolve threads, request reviewers,
comment on lines of the diff, then submit those comments together with a verdict (comment, approve or request changes),
pinned to the commits of the diff on screen: when new ones are pushed, that diff stays until you press **Load new
commits**. Comments not submitted yet stay in this browser. Everything you send goes to the forge under your `gh` login.

![The Pull requests panel in NOTREcode: pull requests of three repositories grouped by involvement, with filters, state, size and age](docs/pull-requests-panel.png)

`features.json` lists every feature with the operations it uses and the tests that prove it.

## Requirements

- **A `gh` login** (`gh auth login`). The token is read with `gh auth token --hostname <host>`, kept in memory only,
  never logged or written. Without it the panels show what to run.
- **`git`**, to read each project's `origin` remote, and **`ssh`** when that remote uses a host alias from `~/.ssh/config`
  (`git@github-work:acme/app.git`): `ssh -G` names the real host.
- **Hot reload of the server code** needs `notre config set plugins.imports closure`; with the default (`file`),
  NOTREcode reloads `src/pr-cockpit.plugin.ts` alone.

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

## Update

```sh
jj git fetch
jj new master
pnpm install       # only when pnpm-lock.yaml changed
node --run build
```

Then reload the page. `src/ui/` is not versioned: without the build, the page keeps the old panels, NOTREcode refuses
their calls to the new server code, and a panel can stay on its loading rows without a message.

## Editor

`@effect/tsgo` patches `tsrs` and `oxlint` on `pnpm install` (`prepare`), so `oxlint` reports Effect's diagnostics.
The Effect plugin in `tsconfig.json` runs with `diagnostics: false`, so that a finding is reported once, by `oxlint`.
In VS Code or Cursor, `.vscode/settings.json` selects the workspace's patched `tsrs`; install the Oxc extension to see
lint findings as you type. Other editors: start the workspace's patched `tsrs` as their language server with
`node_modules/.bin/tsrs --lsp -stdio`. `@effect/tsgo` patches only the versions it lists: bump it with `tsrs` and
`oxlint`.
