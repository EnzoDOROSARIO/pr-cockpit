/**
 * The panel kinds PR Cockpit contributes, by the names the plugin registers them under and its views open them with
 * (`IslandEvents.OpenPanel`). Plain values, no `effect` import: the plugin entry and the views both read them.
 */

/** The Pull requests panel: every pull request in the repositories of every NOTREcode project. */
export const PULL_REQUESTS_PANEL_KIND = 'pr-cockpit.pull-requests'

/**
 * The Pull requests panel's params (`PanelKind.params`): its filters, sort and search, which the layout keeps with the
 * panel (`IslandEvents.ParamsChanged`) and hands back as text (`IslandParams`).
 */
export const PULL_REQUESTS_PANEL_PARAMS = ['state', 'involvement', 'project', 'draft', 'review', 'checks', 'sort', 'search'] as const
export type PullRequestsPanelParam = (typeof PULL_REQUESTS_PANEL_PARAMS)[number]

/** The Pull request panel: one pull request in full, one tab per pull request. */
export const PULL_REQUEST_PANEL_KIND = 'pr-cockpit.pull-request'

/**
 * The Pull request panel's params: `host`, `repository` (`owner/name`) and `number` name the pull request, and
 * `pullRequest` holds all three as one value (`host/owner/name#number`, case-folded; `pullRequestTargetKey`), because
 * the layout tells two panels of a kind apart by one param (`PanelKind.instanceKey`): opening a pull request whose tab
 * is open focuses that tab.
 */
export const PULL_REQUEST_PANEL_PARAMS = ['pullRequest', 'host', 'repository', 'number'] as const
export type PullRequestPanelParam = (typeof PULL_REQUEST_PANEL_PARAMS)[number]

/** The param that makes two Pull request panels distinct (`PanelKind.instanceKey`). */
export const PULL_REQUEST_PANEL_INSTANCE_KEY = 'pullRequest' satisfies PullRequestPanelParam

/** The params the Pull request panel cannot open without (`PanelKind.needs`): the palette never offers it bare. */
export const PULL_REQUEST_PANEL_NEEDS = ['host', 'repository', 'number'] as const satisfies ReadonlyArray<PullRequestPanelParam>

/** The thread panel: the pull requests linked to one NOTREcode thread, one tab per thread. */
export const THREAD_PULL_REQUESTS_PANEL_KIND = 'pr-cockpit.thread-pull-requests'

/**
 * The thread panel's params: the thread it shows. NOTREcode fills `threadId` from the focused thread when the palette
 * or `page.panel.open` opens the kind, and from the header's thread when its launcher icon does (`threadLauncher`).
 */
export const THREAD_PULL_REQUESTS_PANEL_PARAMS = ['threadId'] as const
export type ThreadPullRequestsPanelParam = (typeof THREAD_PULL_REQUESTS_PANEL_PARAMS)[number]

/** The param that makes two thread panels distinct: one tab per thread (`PanelKind.instanceKey`). */
export const THREAD_PULL_REQUESTS_PANEL_INSTANCE_KEY = 'threadId' satisfies ThreadPullRequestsPanelParam

/** The thread list's row badge: a `thread.row.badges` slot item, one island per row. */
export const THREAD_PULL_REQUEST_BADGE_SLOT_ITEM = 'pr-cockpit.thread-pull-request-badge'

/**
 * The left rail's Pull requests button (a `shell.rail-foot` `SlotItem` running `page.panel.open`): it opens the Pull
 * requests panel in the main area. Also the button's element id, so it is unique on the page.
 */
export const PULL_REQUESTS_RAIL_BUTTON = 'pr-cockpit-open-pull-requests'

/**
 * The input of `page.panel.open` that shows the Pull requests panel in the main area: the rail button runs it, and so
 * does the panel itself when it finds itself drawn in a sidebar. `to: 'main'` moves the one open instance there from
 * wherever it sits (a left sidebar tab an older PR Cockpit put in the rail, or a move the person made) and wins over the
 * place the page remembers for the kind on this device; without it, a tab sitting in a sidebar stays there whenever that
 * remembered place is a sidebar.
 */
export const OPEN_PULL_REQUESTS_IN_MAIN = { kind: PULL_REQUESTS_PANEL_KIND, to: 'main' } as const
