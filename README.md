# pr-cockpit

A [NOTREcode](https://github.com/astahmer/NOTREcode) plugin: a PR dashboard for the repositories of your NOTREcode
projects, with [Effect UI](https://github.com/Effect-TS/ui) views styled with [YumCSS](https://github.com/astahmer/yumcss).
It adds three panels: **Pull requests**, every pull request in the repositories of every NOTREcode project, grouped by
your involvement, filtered, sorted by merge readiness and searchable, opened in the main area from a button in the left
rail that wears a pill counting the pull requests that await your review; **Pull request**, one pull request in full (description, reviewers, labels, checks,
where it stands), opened beside the list from a row; and **Linked pull requests**, the pull requests of one NOTREcode
thread (found from its branch or linked by you), opened from an icon in every thread header. A badge on each thread
list row shows the thread's current pull request. Where a pull request stands, both of the last two panels offer its
next action: **Ready for review**, **Merge** (after a confirmation, pinned to the commits you saw), and **Fix checks** or
**Resolve conflicts**, which put a prepared prompt into a linked thread's message box for you to review and send. The
**Pull request** panel also starts a new thread on an open pull request's branch, in a workspace of its own.

## Requirements

- **A `gh` login.** PR Cockpit reads pull request data from the forge's API (GitHub's, today) with the token of your
  existing [GitHub CLI](https://cli.github.com) login: run `gh auth login` once. The token is read with
  `gh auth token --hostname <host>` and kept in memory only; it is never logged or written to disk. Without `gh`, or
  without a login, the list answers a sign-in state that says what to run.
- **`git`**, to read each project's `origin` remote.
- **Hot reload of the server code** under `src/` needs the NOTREcode setting `plugins.imports` set to `closure`
  (`notre config set plugins.imports closure`). With the default (`file`), NOTREcode reloads `src/pr-cockpit.plugin.ts`
  alone and keeps the files it imports as they were.

## Layout

All hand-written plugin source is under `src/`, which is the folder NOTREcode loads; the build's output sits in `src/ui/`
and holds no source.

| Path                                   | What it is                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/pr-cockpit.plugin.ts`             | The plugin entry NOTREcode loads, wiring only: the operations' implementations, the `threads.purge` observer, `exposeTools`, `serveUiFolder` (which serves `src/ui/`) and `contributeUi`                                                                                                                                           |
| `src/ui-metadata.ts`                   | The UI contributions as data (`satisfies UiContribution`): the three panel kinds, the left rail's button, the thread header's launcher (`threadLauncher`), the thread list's row badge and the palette entry (`paletteLabel`)                                                                                                      |
| `src/exposures.ts`                     | How every `prCockpit.*` operation is exposed: to PR Cockpit's own views only (`View`)                                                                                                                                                                                                                                              |
| `src/contracts/pr-cockpit-panels.ts`   | The panel kinds' ids and params, shared by the UI contributions and the views                                                                                                                                                                                                                                                      |
| `src/contracts/`                       | The `prCockpit.*` operation contracts: what a view calls and decodes                                                                                                                                                                                                                                                               |
| `src/domain/`                          | Forge-neutral Schemas and pure rules (pull request targets, details and checks, merge readiness, sorts, grouping, checks rollup, next action, permitted actions, actions and their refusals, filters, thread links, the current pull request, link text, branch pull requests)                                                     |
| `src/server/`                          | The operations' implementation: the PR list, pull request detail and pull request action services, the forge strategy, registry and rate limits, the GitHub strategy and port, git, NOTREcode's threads, the thread links (store, operations, badge feed, sweep)                                                                   |
| `src/testing/`                         | Reusable test implementations: an in-memory forge strategy, a replaying GitHub port, a scripted process spawner, an in-memory thread kernel, the thread link server on in-memory SQLite, fixtures                                                                                                                                  |
| `src/views/pull-requests/`             | The Pull requests panel: the island (`pull-request-list-panel.ts`, default-exporting NOTREcode's `IslandModule`), its messages, view, params and focus hand-over                                                                                                                                                                   |
| `src/views/pull-request-detail/`       | The Pull request panel: the island (`pull-request-detail-panel.ts`), its messages, view and params                                                                                                                                                                                                                                 |
| `src/views/thread-pull-requests/`      | The Linked pull requests panel: the island (`thread-pull-requests-panel.ts`), its messages, view and params                                                                                                                                                                                                                        |
| `src/views/thread-pull-request-badge/` | The thread list's row badge (`thread-pull-request-badge.ts`) and the one badge feed every row, panel and header follows                                                                                                                                                                                                            |
| `src/views/pull-request-actions/`      | The pull request actions both panels draw: which control a pull request gets and the action state (`pull-request-action-state.ts`), the action place and the merge dialog (`pull-request-action-view.ts`), the hand-over prompts and page commands (`thread-handoff.ts`)                                                           |
| `src/views/components/`                | Presentation pieces the panels share: the PR row, state, checks, check and reviewer icons, label chips, author, change size, relative time, the status line, the sign-in state, Refresh, linked text, the clipboard                                                                                                                |
| `src/views/queries/`                   | What the views read from the server: `readPullRequestListPage` (the list, page by page), `readProjects` (the project filter), `readPullRequestDetail`, `readPullRequestChecks`, `readPullRequestLinkedThreads` and `readThreadPullRequests`; the answer a panel holds (`RemoteAnswer`) and its read-again timer (`readAgainEvery`) |
| `src/views/testing/`                   | The views' test kernels: a JSON-faithful fake `KernelClient`, the real PR server (list and details) and thread link server over in-memory forges, answer pages                                                                                                                                                                     |
| `src/views/design/`                    | The YumCSS preset (NOTREcode's `--notre-*` styling contract as tokens) and the one `css` instance                                                                                                                                                                                                                                  |
| `src/ui/`                              | Build output, gitignored, no source: the island bundles `node --run build` writes from `src/views/` (`<name>.js` + `.css`)                                                                                                                                                                                                         |
| `src/node_modules/`                    | Written by NOTREcode when it loads the plugin, gitignored by its own `.gitignore`: shims that make `effect` and `@notrecode/*` resolve to the host's copies. Leave them alone                                                                                                                                                      |
| `notrecode.plugin.json`                | The manifest `notre plugins install` reads (`entry: src/pr-cockpit.plugin.ts`). A plugin loaded from `plugins.directories` ignores it                                                                                                                                                                                              |
| `features.json`                        | What PR Cockpit does, one entry per feature with its operations and the tests that prove it, in the format of NOTREcode's own plugins                                                                                                                                                                                              |
| `scripts/build-ui.ts`                  | Builds each view into `src/ui/<name>.js` + `.css`, the way NOTREcode's own `buildIslands` does                                                                                                                                                                                                                                     |
| `scripts/lent-modules.ts`              | What the NOTREcode page really lends a prebuilt island (`LENT`, stamped with the NOTREcode commit it was checked against): the build, the tests' stand-ins and the bundle check read it                                                                                                                                            |
| `types/notrecode-host.d.ts`            | Types for the NOTREcode modules the plugin imports, hand-copied from NOTREcode; the installation provides them                                                                                                                                                                                                                     |
| `test/notrecode-host/`                 | Test stand-ins for those modules (the kernel's `defineOperation`, the storage helpers' `migrate`, what the page lends the views), used by vitest only                                                                                                                                                                              |
| `test/node-sqlite-sql-client.ts`       | A test-only `SqlClient` over an in-memory `node:sqlite` database, for the link store's SQL                                                                                                                                                                                                                                         |

Every server-side file lives under `src/`: a file outside it would resolve a second copy of `effect` and break Schema and
service identity with the host. Files under `src/domain/` and `src/contracts/` import from `effect` only what the
NOTREcode page lends a prebuilt island (`LENT` in `scripts/lent-modules.ts`), so the views can import them.

Why this shape, from NOTREcode's plugin host (`packages/plugin-host/src/`) at the commit `types/notrecode-host.d.ts`
names:

- **`src/` is the plugin directory.** NOTREcode loads only the `*.plugin.ts` files directly inside a directory listed in
  `plugins.directories` (`history.ts`, a non-recursive read), and gives such a plugin no manifest: `notrecode.plugin.json`
  and its `entry` are read only by `notre plugins install`. So the entry sits at `src/pr-cockpit.plugin.ts`.
- **Shims go beside the entry.** Before loading it, NOTREcode writes `<directory>/node_modules/` shims for `effect`,
  `effect/*` and `@notrecode/*` (`plugin-api.ts`, `writePluginApiShims`), so everything under `src/` resolves the host's
  instances. It never overwrites a package it did not write: listing the repository root instead would leave the
  repository's own `effect` in place, a second copy at runtime.
- **The views' bundles must be `src/ui/`.** With `plugins.imports: closure`, a plugin's version is its relative import
  graph plus the `ui/` folder beside the entry (`closure.ts`), so a rebuilt island loads as a new version and open panels
  pick it up. That is also the folder `serveUiFolder` serves. The view source therefore lives in `src/views/`.
- **What a save reloads.** The host watches `src/` recursively, `node_modules` and dot folders aside: a save of any `.ts`
  there, a view or a test included, makes it hash the entry's import graph again; only a change inside that graph, or in
  `src/ui/`, is a new version, so an edit to a view or a test reloads nothing.

## Operations

All `prCockpit.*` operations are for PR Cockpit's own views (`View` exposures): never agent or MCP tools. That includes
`runAction`: an agent cannot mark ready or merge through PR Cockpit; only a person pressing a button in a view can.

| Operation                                   | Kind         | What it does                                                                                  |
| ------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| `prCockpit.pullRequests.list`               | query        | Pull requests of every project's repository (and each fork's parent), filtered, with problems |
| `prCockpit.pullRequests.reviewRequestCount` | query        | Open pull requests awaiting your review, for a badge; a background read                       |
| `prCockpit.pullRequests.detail`             | query        | One pull request in full (`{ host, repository, number }`), with the forge's capabilities      |
| `prCockpit.pullRequests.checks`             | query        | Every check on one pull request's head commit, with their rollup                              |
| `prCockpit.pullRequests.runAction`          | mutation     | Runs one action on a pull request (`{ pullRequest, action }`): mark ready, or merge           |
| `prCockpit.pullRequests.linkedThreads`      | query        | The threads one pull request is linked to (`{ host, repository, number }`), newest link first |
| `prCockpit.pullRequests.startThread`        | mutation     | Starts a thread in a new workspace on an open pull request's branch (`{ pullRequest }`)       |
| `prCockpit.forges.list`                     | query        | Each forge's capabilities and who you are signed in as, or what to run to sign in             |
| `prCockpit.pullRequests.invalidate`         | mutation     | The refresh buttons: forgets shared answers (all, or one pull request's) and signals views    |
| `prCockpit.pullRequests.refetchSignals`     | subscription | One signal each time open views should read again, naming the pull request when it is one     |
| `prCockpit.threads.pullRequests`            | query        | One thread's linked pull requests (`{ threadId }`), current one first, with their snapshots   |
| `prCockpit.threads.linkPullRequest`         | mutation     | Links a pull request to a thread from its address or its number (`{ threadId, text }`)        |
| `prCockpit.threads.unlinkPullRequest`       | mutation     | Unlinks one (`{ threadId, pullRequest }`): a manual link is deleted, a branch link dismissed  |
| `prCockpit.threads.pullRequestBadges`       | subscription | Every thread's badge: a snapshot, then a change per thread; always input `{}`                 |

`detail` and `checks` take `{ host, repository: 'owner/name', number }` and answer `Found` (with `fetchedAt`) or an
outcome a view draws: `SignInRequired` (what to run), `NotFound`, `UnsupportedHost` or `ForgeRequestFailed`. A detail
holds everything a list row does plus the description (Markdown text), reviewers (each `approved`,
`changes-requested`, `commented` or `pending-request`), comment and commit counts, the head commit, branches and fork
owner, merged and closed times, and the merge facts: merge status (`clean`, `blocked`, `behind`, `unstable`,
`conflicting`, `draft`, `unknown`), the merge methods the repository allows, its default, and the actions the viewer's
permissions allow (`viewerPermissions`), which a view intersects with the forge's capabilities
(`permittedPullRequestActions`). A check has a name, its workflow, a status (`pending`, `action-required`, `success`,
`failure`, `skipped`, `neutral`, `cancelled`), its details link, whether it is required (when the forge says) and its
start and end times; the rollup is the domain's `rollupChecksState`. `invalidate` takes `{}` or
`{ pullRequest: { host, repository, number } }`; a signal's `reason` is `invalidated` or `pull-request-changed`.

`runAction` takes `{ pullRequest: { host, repository, number }, action }`, the action being `{ _tag: 'ready' }` or
`{ _tag: 'merge', method: 'merge' | 'squash' | 'rebase', expectedHeadSha }` (the head commit the person saw: required).
It answers `Done`, `HeadMoved` (`headSha`: the new head), `NotPermitted` (`message`: the forge cannot run it, the
viewer's permissions do not allow it, or the repository does not allow that merge method), `Blocked` (`message`: the
forge's own reason, such as a conflict, a required review or the repository's rules), or the read outcomes above
(`SignInRequired`, `NotFound`, `UnsupportedHost`, `ForgeRequestFailed`). `linkedThreads` answers
`{ threads: [{ threadId, title, linkedAt }] }`, most recently linked first, leaving out dismissed links and archived or
deleted threads; its failure is `PrCockpitThreadLinksUnavailable`. More actions (close, reopen, convert to draft, update
the branch, auto-merge) are more cases of the same action Schema (`PullRequestAction` in
`src/domain/pull-request-action.ts`), each tagged with the `ForgeAction` that gates it: callers do not change.

The thread operations answer outcomes as values too. `pullRequests` answers `Listed` (`entries`: each link with its
forge's name and capabilities, `current`: `{ pullRequest, otherOpenCount }`, `signIn`: forges that need a sign-in) or
`ThreadNotFound`. `linkPullRequest` answers `Linked` (`{ link, revived }`), `AlreadyLinked`, or a refusal whose
`message` the link dialog shows: `InvalidText`, `UnsupportedHost` (an address on a host no strategy serves),
`NoProjectRepository` (a number, but no project repository to read it in), `PullRequestNotFound`, `SignInRequired`,
`ForgeRequestFailed`, `ThreadNotFound`. `unlinkPullRequest` answers `Unlinked` (`{ source }`) or `NotLinked`.
`pullRequestBadges` emits `Snapshot { badges: [{ threadId, badge }] }` then `Changed { threadId, badge | null }`, a
badge being `{ pullRequest, title, state (draft, open, merged, closed, unknown), isDraft, checksState, otherOpenCount }`.
Their store and thread failures are the operations' error, `PrCockpitThreadLinksUnavailable` (`message`, `hint`).

The server talks to forges only through `ForgeStrategy` (`src/server/forge/forge-strategy.ts`), in domain types;
`ForgeRegistry` picks the strategy from a repository's host (`github.com` → the GitHub strategy; any other host is
reported unsupported). The GitHub strategy reaches the network only through `GitHubPort`, whose real adapter calls
GitHub's API with the global `fetch` (NOTREcode lends a plugin no HTTP client). List answers are shared for 30 seconds,
each forge's rate limit is tracked from its answers, and background reads stop under 10% of it. A pull request's detail
is shared for 60 seconds (10 minutes once merged) and its checks for 15 seconds; failures are never shared. When a
fresh detail or checks read finds what a list row shows changed since the last read (title, state, draft, review,
mergeability, head commit, checks rollup), the server forgets the list's shared answers and signals
`pull-request-changed` with that pull request, so open lists read it again. GitHub answers a detail with one GraphQL
query (`PrCockpitPullRequestDetail`) and checks with another (`PrCockpitPullRequestChecks`, the head commit's check
runs and commit statuses, 100 a page). `ForgeStrategy.pullRequestForBranch` (`{ repository, headRepository,
headBranch }` → the newest open pull request whose head is that branch in that head repository, else the newest of any
state, with when it closed) is `PrCockpitBranchPullRequests` on GitHub (`repository.pullRequests(headRefName:)`,
filtered on the head repository's owner and name, since a fork of the same name elsewhere matches the branch too);
`ForgeStrategy.pullRequestTargetFromUrl` reads `/owner/name/pull/42` addresses. `ForgeStrategy.runAction`
(`pullRequest`, `action` → `Done`, `HeadMoved`, `NotPermitted` or `Blocked`, a sign-in and a failed request being its
errors) runs one action as the viewer; a merge must be refused by the forge itself when the head moved, and an action
already done (a draft already ready, a merge already landed at that head) answers `Done`, so a retry after a lost answer
is safe. On GitHub it reads the pull request's node id, state, draft flag and head (`PrCockpitPullRequestActionTarget`),
then runs `markPullRequestReadyForReview` (`PrCockpitMarkPullRequestReady`) or `mergePullRequest`
(`PrCockpitMergePullRequest`, with `expectedHeadOid` and `mergeMethod` `MERGE`, `SQUASH` or `REBASE`). A mutation is
never retried; a refusal typed `FORBIDDEN` is `NotPermitted`, any other is `Blocked` with GitHub's message, unless the
head read again moved (`HeadMoved`); an answer lost to the network or a 5xx says the action may have happened. The
mutation and input names were checked against GitHub's schema by introspection only: no mutation is ever run by the
tests. Each forge's rate limit lives in
`ForgeRateLimits`, which the PR list, the review-request count and the thread link sweep share.

The view runs on the page's own Effect, `@effect/ui` and Schema: the build leaves them out and reads them from the page
when the island loads. The page lends only part of them (`LENT` in `scripts/lent-modules.ts`): of `@effect/ui`, the
namespaces its own build keeps (`Command`, `Component`, `Head`, `Mount`, `Subscription`, `UiSchema`, `View`), so no
`Query`, although NOTREcode declares the module lent whole. The views therefore read the server through Commands into
their Model (a `RemoteAnswer` per read) and read again on a timer Subscription (`readAgainEvery`, skipped while the page
is hidden), on signals and on focus. The build refuses a view, or anything it bundles, that reads from the page a name
or a member the page does not lend, and refuses to bundle a second copy of `effect` or `@effect/ui`. Every `css.class()` call is folded into class names at build time and the sheet keeps only the
atoms, which read the page's `var(--notre-…)`, so the panel follows NOTREcode's theme and dark mode.

## The Pull requests panel

`pr-cockpit.pull-requests` is a single-instance panel kind opened in the main area by a button in the left rail (a
`shell.rail-foot` slot item running `page.panel.open` with `to: 'main'`, `pr-cockpit-open-pull-requests`; a person can
drag it up among the rail's tabs) and by the palette (**Open pull requests**). It has no rail tab (`rail: true`): the
page shows a rail tab's panel in the left sidebar, 240 px wide, and a press on a rail tab only shows it there. A device
that was offered the old tab keeps it in its saved layout, so the panel moves itself: mounted in a sidebar (the page
draws each sidebar inside `[data-wb-dock]`), it runs `page.panel.open` with `to: 'main'`, which moves the one instance,
its filters kept, to the main area and leaves the rail without the tab. `to: 'main'` also wins over a sidebar the page
remembers for the kind on that device (`notrecode.panel.places`). Its pill, on the rail button and the tab, counts the open pull requests that await your review
(`prCockpit.pullRequests.reviewRequestCount`, field `count`), read again on each refetch signal. It fills the pane
(`pageColumn: false`), rows stretching to its width, with the page's inset (narrower in a narrow pane or on a phone),
the page's own header, segmented filters, selects, empty and failed states.

- **Opening a pull request.** A plain press on a row (an unmodified primary click, or Enter on its link) opens the
  Pull request panel on it beside the list (`IslandEvents.OpenPanel` with `beside`); a middle or modifier click still
  opens the pull request on the forge in a new tab.
- **Rows.** Line 1: the state icon (open, draft, closed, merged, with a warning triangle while the branch conflicts with
  its base), `#number`, the title, the checks and review icons and `+additions −deletions`. Line 2: the author, the
  repository, up to three labels and when it was updated. Every icon is an image with its own name and tooltip. The
  `#number title` is a link to the pull request on the forge, and its hit area covers the row.
- **Grouping and order.** Authored, Review requested, Others while it shows everyone's; one list otherwise. Sorted on the
  page with the domain's `sortPullRequests` (merge readiness by default, recently updated, newest).
- **Filters and search.** State, involvement, project, drafts, review and checks go to the server. The search box asks
  the server once typing has stopped for 250 ms, and the rows already shown are matched at once.
- **Params.** The filters, the sort and the search are the panel's params (`state`, `involvement`, `project`, `draft`,
  `review`, `checks`, `sort`, `search`), kept with the layout through `IslandEvents.ParamsChanged`, so a reload opens the
  list as it was left. The layout mounts the body again on new params, so the panel sends them on a deliberate change (a
  filter, the sort, Enter in the search box, Clear search, Reset filters) and when the window loses focus, never while a
  search is being typed. The first page read for each set of filters is kept in the island's module
  (`pull-request-list-memo.ts`), which outlives the remount: the new body draws it at once (or the last list read,
  quieter, while its own loads) and reads again once it is 10 seconds old; the control just used gets the focus back in
  the new body.
- **Freshness.** The list (`ReadPullRequestList`, switched so a newer read cancels an older one) is read at once on a
  filter change and once typing has held still for 250 ms on a search; again every 5 minutes while the page shows (the
  timer skips while it is hidden), when the window regains focus once the answer is 10 seconds old, on each
  `prCockpit.pullRequests.refetchSignals` signal, and on Refresh (`prCockpit.pullRequests.invalidate`, then a read).
  "Load more pull requests" appends the next page while the answer says more match.
- **States.** Skeleton rows while loading; the sign-in state naming what to run (`gh auth login …`) with Retry; a failure
  with Retry; "No projects", "Nothing matches “…”", "Nothing under these filters" and "No pull requests"; and a banner under
  the rows listing what could not be listed (an unsupported host, an unreadable repository, a rate limit…).

Authors show as their initial: the page's content security policy (`img-src 'self' data: blob:`) refuses the forge's
avatar images.

## The Pull request panel

`pr-cockpit.pull-request` (**Pull request**) shows one pull request, one tab per pull request (`multiple: true`). Its
params are `host`, `repository` (`owner/name`) and `number`, plus `pullRequest`, all three as one value
(`github.com/octo-org/octo-repo#7`): the layout tells two panels of a kind apart by one param (`instanceKey`), so
opening a pull request whose tab is open focuses that tab. `needs` keeps the palette and the launcher from offering it
bare, and it opens beside the view that asked for it (`opensIn: 'beside'`). It names its tab `#number title` once the
pull request is found (`IslandEvents.TitleChanged`).

- **Header.** The state icon and the title, Refresh; under them the repository, `#number` in its state's colour, the
  state, the author, when it was updated, `base ← head` (with the fork's owner), the files changed and `+additions
  −deletions`.
- **Where it stands.** A conflict notice (`Conflicts with main`) while it is open and conflicting, then the action place
  from the domain's next action (`nextPullRequestAction`, on the newest checks rollup): **Ready for review**, **Merge**,
  **Fix checks** or **Resolve conflicts** (see [Pull request actions](#pull-request-actions)), or the status line when
  none applies: Has conflicts or Checks failing with no linked thread, Draft, Checks running, blocked by the repository's
  rules, Waiting for someone who can merge, Merged, Closed without merging. Fix checks and Resolve conflicts hand over
  to the most recently linked thread (`prCockpit.pullRequests.linkedThreads`); when several threads link the pull
  request, the button names it (`Fix checks in “Queue merges”`), and its tooltip says so either way.
- **Links.** Start thread (open pull requests only, see [Starting a thread on a pull request](#starting-a-thread-on-a-pull-request)),
  Open on GitHub (the forge's name), Copy link, and Refresh in the header.
- **Sections.** Description; Reviewers, each with their state; Labels; Checks, a rollup line ("2 failing, 1 in
  progress, 8 successful") then every check failing first, each linking to its details page, required ones marked;
  Comments, with the commit count.
- **Description.** Plain text with its line breaks and its `http(s)` addresses as links: the page lends islands no
  Markdown renderer, so Markdown shows as written, and forge-provided HTML is never injected (the content security
  policy would block a description's remote images anyway).
- **Freshness.** The detail is read again every 10 minutes while the page is visible and on a window focus once it is
  a minute old; the checks every 45 seconds while one runs or waits for an action or none has reported, every 60
  seconds otherwise; both on a refetch signal about everything or a refresh of this pull request, and on Refresh
  (`prCockpit.pullRequests.invalidate` for this pull request, then a read), and after an action. Nothing is read on a
  timer while the page is hidden.
- **States.** A skeleton while loading; the list's sign-in state (`ForgeSignInState`); not found, with Retry; a failure
  with Retry; and "No pull request named" for params that name none.

## Thread links

A NOTREcode thread has zero or more linked pull requests. A link is the thread, the pull request
(`{ host, repository, number }`), its address, how it came (`manual`: linked by you; `branch`: found from the
thread's branch), when, and a snapshot of the last read (state, draft, title, branches, author, checks rollup, review
decision, mergeability, size, merge facts, updated, closed, synced; `null` until the first read).

- **Store.** One table in NOTREcode's shared SQLite database, `pr_cockpit_thread_pull_requests` (primary key
  `thread_id` + `pull_request_key`, the case-folded `host/owner/name#number`; `source`, `linked_at`, `dismissed_at`,
  `snapshot` as JSON), created by `migrate({ plugin: 'pr-cockpit' })` from `@notrecode/storage` on every start
  (forward-only). Unlinking a manual link deletes its row; unlinking a branch link sets `dismissed_at`, so the sweep
  never adds it back, and linking that pull request by hand revives it as `manual`. Links survive archiving. A
  thread's links go when it is deleted: `threads.purge` is observed (an `observe` contribution on that operation, by
  id), and every start reconciles the linked threads against `threads.get`. `threads.watch` reports archiving, never a
  deletion, so it is not used for this.
- **Current pull request** (`currentPullRequestOf`): the one open link; the most recently updated open one when
  several are open, with the count of the other open ones; the most recently updated of any state when none is open.
  The aggregate state: draft when every open one is a draft, else open when any is, else merged when all are, else
  closed; unknown while none has been read.
- **Linking.** The text is a pull request's address (its host must have a strategy; other repositories on that host
  are fine) or `#42` / `42`, read in the thread's project repository, the parent first when the project's `origin` is a
  fork, then the fork itself. A link is made only once the forge has answered the pull request (through the detail
  cache), so it starts with a snapshot.
- **Sweep** (`ThreadLinkSweep`). One fiber, started when the first client follows `prCockpit.threads.pullRequestBadges`
  and stopped when the last one leaves (row badges and open thread panels follow it). Every 30 seconds it asks a pure
  schedule (`dueSweepWork`) what is due:
  - fresh reads of linked pull requests, through the detail cache, as background reads (skipped for a forge under 10%
    of its rate limit): every minute while updated in the last 30 minutes, every 5 minutes otherwise, never again once
    merged, and a closed one for 24 hours after it closed. A read that changes what a badge or a row shows announces
    the threads that link it.
  - branch lookups of unarchived threads with a project: every minute for a thread updated in the last 24 hours, every
    30 minutes otherwise. The thread's workspace branch comes from `workspaces.changes` (a thread with no workspace,
    `WorkspaceNotFound`, or no single bookmark is skipped), the repository from the project's `origin`, and the forge's
    pull request for that branch from the origin and its fork parent. A pull request closed before the thread was
    created is skipped; a new one becomes a `branch` link and is read at once. A thread with an open link on its
    branch is not looked up.

**Linked pull requests panel** (`pr-cockpit.thread-pull-requests`): params `['threadId']`, one tab per thread
(`instanceKey: 'threadId'`), opened beside, with an icon at the end of every thread header (`threadLauncher`).

- **Rows.** The state icon (with the conflict mark; a neutral clock, "Waiting for forge state", before the first
  read), `#number` (its tooltip and the link's description say "Linked by you" or "Found from this thread's branch" and
  when), the title, the checks and review icons for an open one, `+additions −deletions`; then the author, the
  repository, `head → base` and when it was updated; then the status line the Pull request panel shows, in the place
  the action place (`data-pr-action-slot`): Ready for review, Merge, Fix checks or Resolve conflicts (handing over to
  this thread), or the status line when none applies. A plain press opens the Pull request panel beside; a middle or
  modifier click opens the forge's page. The row's actions: Open on GitHub, Copy link, Unlink from thread (Dismiss
  from thread for a link found from the branch).
- **Footer.** `N open · N linked · synced <age>`, and Link pull request: a dialog (the page's lent `Dialog`) with one
  field, "Pull request URL or #42", that refuses text that is neither at once and shows the server's refusals under
  the field; Enter submits.
- **States.** A skeleton; "No linked pull requests" with Link pull request; the sign-in state; a failure with Retry;
  "Thread not found"; "No thread named".
- **Freshness.** The links are read again on each badge feed change about the thread, every minute while the page is
  visible (a local read: no forge call), and on Retry.

**Row badge** (`thread.row.badges`, `ui/thread-pull-request-badge.js`, one island per row): nothing for a thread
without live links; otherwise the aggregate state's glyph, `#number` and `+N` for the other open ones, one image
labelled "Pull request #12, open: title". Every row follows the page's one badge stream: its input is always `{}` and
it asks the connection to replay, so the page shares one server stream however many rows it draws, and each row keeps
its own thread's badge. The badge is not a control: the thread list hosts row badges without an event handler, so a
press opens the thread like the rest of the row, and the header's launcher icon opens the panel.

## Pull request actions

Both the Pull request panel and each row of the Linked pull requests panel draw one control in place of the status
line, from the next action, gated on the forge's capabilities narrowed by the viewer's permissions and the repository's
merge methods (`permittedPullRequestActions`): a forge without the capability, or a viewer without the permission, sees
the status line only.

- **Ready for review** (a draft the viewer may mark ready) runs `prCockpit.pullRequests.runAction` with `ready` at once:
  the button says "Marking ready…" while it runs, then "Marked ready for review" until the refreshed pull request shows
  it ready.
- **Merge** (open, checks passing or none, not blocked by the repository's rules, a merge method allowed) opens a
  dialog: "Merge pull request?", `#number` and the title, `base ← head`, and a choice among the methods both the forge
  and the repository allow, the repository's default chosen (nothing is remembered per person). Merge sends the chosen
  method and the head commit seen when the dialog opened: the server refuses on a fresh read when the head moved, and
  GitHub itself refuses through `expectedHeadOid`, so nobody merges commits they have not seen. While the merge runs
  the dialog is busy ("Merging…") and a second press sends nothing. The dialog closes on the answer, which shows on the
  pull request: "Merged"; "New commits were pushed since you opened this dialog" with **Review new commits**, which
  reads the pull request again; a refusal (not permitted, blocked) with the forge's or PR Cockpit's reason; a failure
  with **Retry**, which sends the same merge, pinned to the same head, again (safe: a merge already landed at that head
  answers done).
- **Fix checks** (failing checks) and **Resolve conflicts** (a conflicting branch) are offered only when a thread links
  the pull request: in the Linked pull requests panel, that thread; in the Pull request panel, the most recently linked
  one. They put a prompt into that thread's message box and send nothing: the person reads it, changes it if they want,
  and sends it. Fix checks names the pull request (`#n`, title, address), lists the failing checks with their details
  links (the thread panel reads them first), and asks to find out why each fails, fix the cause and push to the head
  branch; Resolve conflicts asks to bring the head branch up to date with the base, keeping both sides' intent, run the
  project's checks and push. The prompts are pure functions (`src/views/pull-request-actions/thread-handoff.ts`).
- **Pending checks** show "Checks running", with no button.

After any action (or a refusal found on its fresh read), the server forgets the shared answers about that pull request
(detail, checks, the list), reads the snapshots of the thread links to it again (announcing those threads on the badge
feed) and sends a refetch signal, so every open list, detail and thread panel shows the new state. A thread link's
snapshot keeps the head commit (`headSha`) a merge from the thread panel is pinned to.

**Handing a prompt to a thread.** An island has no API of its own for a thread's composer: it emits two page commands,
in this order, from one update, as `IslandEvents.RunCommand`: `thread.open { threadId }` (with `title` when the panel
knows it), then `composer.type { text }`. The page runs each as if the person ran it, one after the other. `thread.open`
shows the thread at once: a tab already showing it is activated, else the focused thread tab shows it (or a new thread
tab opens where the focus is); the page applies that within the same update (`shownNow` in NOTREcode's
`apps/web/src/web/shell/shell-update.ts`), so `composer.type`, which writes into the current thread tab's message box,
writes into that thread. The prompt replaces what the message box held. Nothing is sent.

## Starting a thread on a pull request

**Start thread** in the Pull request panel runs `prCockpit.pullRequests.startThread { pullRequest }`, which:

1. reads the pull request again, and refuses one that is closed or merged (`NoCheckout`);
2. picks the first NOTREcode project (`projects.list` order) whose `origin` holds the head branch: for a pull request
   from the repository itself, a project whose `origin` is that repository; for one from a fork, a project whose
   `origin` is a fork of the pull request's repository owned by the head's owner. None, or a project of several
   repositories (`workspaces.startOptions` answers `multi`), is `NoCheckout` with what to clone;
3. fetches `origin` (`vcs.fetch`), then calls NOTREcode's `workspaces.startThread { title: '#7 Title', project, base }`
   with `origin/<branch>` (git) or `<branch>@origin` (jj), the names `workspaces.startOptions` lists. NOTREcode creates
   the thread, then its workspace beside the project, and archives the thread again when the workspace cannot be made
   (`StartFailed`, with git's or jj's words);
4. links the pull request to the new thread (`linkPullRequest` with its address); a link that fails is reported in
   `linkFailure` and the thread stays started.

The panel then opens the thread and writes a prompt into its message box (the two page commands of
[Handing a prompt to a thread](#pull-request-actions)), sending nothing: the pull request, the base the workspace
starts from, and how to push. NOTREcode's `workspaces.create` always checks a workspace out on a branch of its own
(`thread-<id>`, git) or a new change (jj), never on the pull request's branch itself, so the prompt names the push that
updates the pull request: `git push origin HEAD:<branch>`, or tracking and moving the `<branch>` bookmark then
`jj git push --bookmark <branch>`. The thread's link, not its branch, is what ties it to the pull request: the branch
sweep would never find `thread-<id>`.

## Scripts

```sh
pnpm install
node --run build       # src/views → src/ui
node --run dev         # the same, rebuilding on save
node --run typecheck
node --run lint        # oxlint: @cloudflare/oxlint-config + Effect's recommended rules + @yumcss/lint-plugin
node --run fmt         # oxfmt, NOTREcode's config
node --run test        # vitest: src/**/*.test.ts and scripts/**/*.test.ts, outside NOTREcode
node --run check       # fmt:check, lint, typecheck, build, test
```

## Tests

`node --run test` runs vitest with `@effect/vitest` (4.1.7, matching `effect`). The tests run outside NOTREcode, which
takes two arrangements, both in `vitest.config.ts`:

- **`effect` from the repository.** Inside `src/`, a bare `effect` import resolves to the shim NOTREcode writes into
  `src/node_modules/` when it loads the plugin; the shim re-exports the host's copy and throws anywhere else. The
  config resolves `effect` and every `effect/*` subpath imported from `src/` from the repository root instead, so
  tests, `@effect/vitest` and the typecheck share the one `effect@4.1.7` in `node_modules`.
- **What the page lends, as it lends it.** A view module (any non-test file under `src/views/` but the test kernels, and
  `src/domain/` and `src/contracts/`) that imports `effect`, `@effect/ui`, `@effect/ui/html` or `@effect/ui-kit`
  gets a stand-in generated from `LENT` that exports only what the page lends: a namespace lent by member is an object of
  those members. A view reading `Query` or `Stream.tick` fails its tests as it fails in the page. Tests import the full
  packages. `scripts/lent-modules.test.ts` reads every built bundle (`src/ui/*.js`, so it runs after the build, as
  `node --run check` does) and checks each name it reads from the page against `LENT`.
- **Stand-ins for NOTREcode modules.** `@notrecode/kernel/operation` resolves to `test/notrecode-host/kernel-operation.ts`,
  which carries the one export the contracts import (`defineOperation`, an identity function in the kernel too), and
  `@notrecode/storage` to a copy of its `migrate` and `transaction`. Each module the page
  lends the views (`@notrecode/web-plugin` and its `client`, `panel`, `icons`, `button-classes`, `design`,
  `dialog-chrome`, `errors` and `select-field`, and `@notrecode/threads/projects`) resolves to a stand-in beside it that copies what the host defines
  (`IslandEvents`, `PanelParts`' markup, `explainError`), with class names of its own. Any other `@notrecode/*` import
  fails the test run with a pointer to the config.

The typecheck covers `src/` (its shims and build output aside), `scripts/`, `test/` and `types/`: `tsc` finds no types in the shims, so it reads `effect` from the root
`node_modules`, and the NOTREcode modules from `types/notrecode-host.d.ts`.

The tests cross real interfaces with faithful stand-ins, never module mocks: the domain rules directly; the GitHub
strategy against `makeReplayingGitHubPort` (GraphQL answers shaped as GitHub sends them, recorded with `gh api graphql`); the HTTP port against a
scripted `fetch` (token re-read on a 401 included); `gh` and `git` against `makeScriptedChildProcessSpawner`; and the
PR list and the pull request details (caches, outcomes, refresh, change signals) against `makeInMemoryForgeStrategy`, a
forge that knows nothing of GitHub. That last one lives in
`src/testing/` so the views' tests reuse it.

The thread links are tested the same way: the link store's SQL against a real SQLite database
(`test/node-sqlite-sql-client.ts`, an Effect `SqlClient` over Node's in-memory `node:sqlite`, migrated with the
storage stand-in), tombstones and revival included; the current-pull-request, aggregate, link-text, branch and schedule
rules directly; the thread operations and the sweep against `makeThreadLinksTestServer` (in-memory forges, an
in-memory thread kernel answering `threads.get`, `threads.list` and `workspaces.changes`), the sweep on `TestClock`:
it runs only while followed, keeps each cadence, finds a fork's pull request in its parent, never re-adds a dismissed
link, and reads nothing under the rate-limit floor.

The pull request actions are tested the same way: the GitHub strategy's `runAction` against the replaying port (the
exact mutation names and variables, `expectedHeadOid` included, and GitHub's refusals mapped to outcomes: head moved,
forbidden, blocked, not found, signed out, a lost answer that is never retried); the operation's service against the
in-memory forge, which runs actions on its details (a head a test moves, permissions, allowed methods, blocking rules)
and answers what a test scripts (fresh reads, refusals before the forge is asked, cache and list invalidation, the link
snapshots read again and announced, the signal); the refusal rule, the controls, the outcomes, the merge dialog's
defaults and the prompts directly; and both panels' flows as stories and scenes (each next action's button or words,
the merge dialog's methods, default, pin, double press, head moved, refusal, failure and Retry, Ready for review, and
Fix checks and Resolve conflicts emitting `thread.open` then `composer.type` with the prompt).

The views are tested as Effect UI recommends: the panel's logic as `Story`s (`*.story.test.ts`: what a message does to
the Model, which Commands it runs, which params it sends), its rendering as `Scene`s (`*.scene.test.ts`: what a person
sees and does, by role and accessible name, each read Command resolved by the test), and the reads against `makeFakeKernelClient`, which sends every value as
JSON through the operation's Schemas, serving the real PR server (the list and the pull request details) over in-memory
forges (`makePrCockpitKernel`). The Pull request panel is tested the same way: its stories cover the params, the tab
title, Refresh, the refetch signals, the window focus and Copy link; its scenes every state, the reviewers, the checks
order, the status line for each next action and the conflict notice. The Linked pull requests panel's stories cover
the params, opening a row, the row menu, unlink, copy, the link dialog's local and server refusals and the refetches;
its scenes every state, the rows, the footer, the menu and the dialog flows. The row badge has stories, scenes and a
test of its feed over the real thread link server (one replayed stream with input `{}`). The kit's dialog stays closed
to the accessibility tree in a scene (its mount opens it in a browser), so its parts are found by attribute.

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

The `src/` folder is a plugin directory: a `*.plugin.ts` file there loads in-process as a "hot" plugin, which a prebuilt
Effect UI island needs.

```sh
node --run build
notre config set plugins.directories '["/Users/enzodorosario/oss/pr-cockpit/src"]'
notre plugins list pr-cockpit      # ● pr-cockpit  hot  0.1.0+…  enabled
```

A running `notre serve` or web app applies the setting without a restart (a new server file under `src/server/` needs the
restart described below). If the plugin fails to load as the setting applies, the server keeps the directories it had and
stops watching this one: `notre plugins history` shows the rejection, and once the plugin is fixed a save does not
retry it there; restart `notre serve` (or apply the setting again) to load it. In the web UI, press the **Pull requests** button in the left rail; or open the palette (⌘K),
type **Open pull requests**, press Enter, and the panel opens in the main area. You can also open it from a group's "+"
menu. Press a row to open its **Pull request** panel beside the list.

While developing, keep `node --run dev` running. A rebuilt island changes `src/ui/`, which with `plugins.imports` set to
`closure` is part of the plugin's version: the plugin reloads and open panels load the new bundle (with `file`, reload the
page; `ui.module` reads `src/ui/` from disk each time). A change to `src/pr-cockpit.plugin.ts` (another panel, an
operation) reloads the plugin on save; a change to a file it imports (`src/server/…`, `src/ui-metadata.ts`) does too only
with `plugins.imports` set to `closure` (see Requirements). That setting applies when `notre serve` restarts: until then
the files a plugin imports stay as first loaded, so a new version of `pr-cockpit.plugin.ts` that needs a new export of
one of them is rejected (`notre plugins history` says which) and the previous version keeps serving.

To stop loading it: `notre config unset plugins.directories` (or remove the path from the list).

To share it later, `notre plugins install <dir | github:…>` reads `notrecode.plugin.json` at the repository root, whose
`entry` is `src/pr-cockpit.plugin.ts`. Two things to know: `src/ui/` is gitignored, so a git install needs the built
files committed or a release step. An installed plugin also runs isolated unless it is granted `trusted`
(`--grant trusted`), and an isolated plugin can only show `Frame` views, not islands.

`features.json` follows the format of NOTREcode's own plugins (`verification/src/features/schema.ts`: each feature's
`id`, `title`, `summary`, `surfaces`, `operations` and `proof`). NOTREcode reads that file only from the plugins in its
own checkout, at build time, for its marketplace: a plugin loaded from `plugins.directories` shows none of it.

NOTREcode writes shims for its own modules into `src/node_modules/` when it loads the plugin. Leave them alone: they are
how `@notrecode/kernel/*`, `@notrecode/runtime-contracts/*` and `effect` resolve to the host's copies. Each shim package's
`package.json` lists only the subpaths the running NOTREcode provides, so a file left over from an older NOTREcode (such
as `@notrecode/docklayout/serve-ui.mjs`) cannot be imported and does no harm.
