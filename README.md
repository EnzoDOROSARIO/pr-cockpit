# pr-cockpit

> **pr-cockpit is now built into NOTREcode.** This repository is archived and gets no more updates. Development continues in
> [astahmer/NOTREcode](https://github.com/astahmer/NOTREcode), folder
> [`plugins/pr-cockpit`](https://github.com/astahmer/NOTREcode/tree/main/plugins/pr-cockpit). The built-in version also has
> fixes that this repository does not have.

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

## Turn it on

The built-in plugin is off by default:

```sh
notre plugins enable pr-cockpit
```

From a source checkout of NOTREcode, write `node apps/cli/src/main.ts` in place of `notre`. Then press **Pull requests** in
the left rail, or run **Open pull requests** from the palette (⌘K).

NOTREcode 0.2.0 and older do not have the plugin: use a later version, or a checkout of `main`.

## Coming from this folder version

Follow this order. While this plugin's folder is still listed in `plugins.directories`, NOTREcode refuses to enable the
built-in one.

1. Update NOTREcode to a version that has the plugin.
2. Take this plugin's folder out of `plugins.directories`, and keep the other folders of the list. This command replaces the
   whole list, so write every folder you keep:

   ```sh
   notre config get plugins.directories
   notre config set plugins.directories '["/path/to/another-plugin/src"]'
   ```

   If this plugin was the only one, run `notre config unset plugins.directories`.
3. Enable the built-in one: `notre plugins enable pr-cockpit`.
4. Reload the page.

Your settings are kept: linked pull requests, saved views, and the last filters used in this browser.

## Requirements

- **A `gh` login** (`gh auth login`). The token is read with `gh auth token --hostname <host>`, kept in memory only,
  never logged or written. Without it the panels show what to run.
- **`git`**, to read each project's `origin` remote, and **`ssh`** when that remote uses a host alias from `~/.ssh/config`
  (`git@github-work:acme/app.git`): `ssh -G` names the real host.

## Work on the old code

```sh
pnpm install
node --run build   # writes src/ui/, which is not versioned
node --run check   # format, lint, types, build and tests
```
