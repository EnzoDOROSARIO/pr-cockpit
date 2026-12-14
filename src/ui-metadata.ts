import type { UiContribution } from '@notrecode/runtime-contracts/ui'
import {
  OPEN_PULL_REQUESTS_IN_MAIN,
  PULL_REQUEST_PANEL_INSTANCE_KEY,
  PULL_REQUEST_PANEL_KIND,
  PULL_REQUEST_PANEL_NEEDS,
  PULL_REQUEST_PANEL_PARAMS,
  PULL_REQUESTS_PANEL_KIND,
  PULL_REQUESTS_RAIL_BUTTON,
  PULL_REQUESTS_PANEL_PARAMS,
  THREAD_PULL_REQUEST_BADGE_SLOT_ITEM,
  THREAD_PULL_REQUESTS_PANEL_INSTANCE_KEY,
  THREAD_PULL_REQUESTS_PANEL_KIND,
  THREAD_PULL_REQUESTS_PANEL_PARAMS,
} from './contracts/pr-cockpit-panels.ts'
import { prCockpitPullRequestsRefetchSignals } from './contracts/pull-request-refresh-contracts.ts'
import { prCockpitReviewRequestCount } from './contracts/review-request-count-contract.ts'
import { prCockpitThreadsPullRequestBadges } from './contracts/thread-pull-requests-contracts.ts'

/*
 * PR Cockpit's UI contributions, as data: the panel kinds, the left rail's button, the thread list's row badge and the
 * thread header's launcher (`threadLauncher` on the Linked pull requests panel kind). The palette entry is the Pull
 * requests panel kind's `paletteLabel`. Each island's `path` is a file `node --run build` writes into `src/ui/`
 * (scripts/build-ui.ts `ISLANDS`), which the plugin entry serves with `serveUiFolder`.
 */

/**
 * The Pull requests panel kind (`pr-cockpit.pull-requests`): every pull request in the projects' repositories, one
 * instance, filling the main area's pane, opened by the rail button and the palette (**Open pull requests**), its pill
 * counting the open pull requests awaiting the viewer's review. Its body is `src/views/pull-requests/pull-request-list-panel.ts`.
 */
const pullRequestsPanelKind = {
  _tag: 'PanelKind',
  plugin: 'pr-cockpit',
  id: PULL_REQUESTS_PANEL_KIND,
  title: 'Pull requests',
  description: 'Pull requests in your projects’ repositories, by merge readiness, with filters and search.',
  icon: 'pullRequest',
  multiple: false,
  // No `rail: true`: a rail tab shows its panel in the left sidebar, where a list with a toolbar of filters is
  // cramped 240 px wide. The rail button below opens it in the main area instead, and so does the palette. A
  // rail tab placed while the kind asked for one stays in the layout; the panel moves itself out of a sidebar
  // as it mounts there (src/views/pull-requests/locate-panel.ts).
  opensIn: 'main',
  // It fills the pane, rows stretching to its width, rather than a centred column.
  pageColumn: false,
  params: PULL_REQUESTS_PANEL_PARAMS,
  paletteLabel: 'Open pull requests',
  keywords: 'pr prs code review merge checks github forge',
  // Its pill: open pull requests awaiting the viewer's review, read again on each refetch signal (the refresh button).
  badge: { operation: prCockpitReviewRequestCount.id, field: 'count', watch: prCockpitPullRequestsRefetchSignals.id },
  source: { _tag: 'Island', module: 'pr-cockpit/ui/pull-request-list', path: 'ui/pull-request-list.js', style: 'ui/pull-request-list.css' },
} satisfies UiContribution

/**
 * The left rail's Pull requests button (`shell.rail-foot`): the page draws it as its own rail button and a press opens the
 * panel in the main area, focusing it when it is open there and moving it there from a sidebar (`page.panel.open` with
 * `to: 'main'`, which also wins over a sidebar the page remembers for the kind on this device). The page puts the kind's
 * pill (`badge`) on a launcher that opens a panel kind, so it keeps the review-request count.
 */
const pullRequestsRailButton = {
  _tag: 'SlotItem',
  plugin: 'pr-cockpit',
  slot: 'shell.rail-foot',
  id: PULL_REQUESTS_RAIL_BUTTON,
  title: 'Pull requests',
  icon: 'pullRequest',
  // Board 100, Install 200, Notifications 300: right under the board, above the page's own buttons.
  rank: 150,
  source: { _tag: 'Command', command: 'page.panel.open', input: { ...OPEN_PULL_REQUESTS_IN_MAIN } },
} satisfies UiContribution

/**
 * The Pull request panel kind (`pr-cockpit.pull-request`): one pull request in full, one tab per pull request, opened
 * beside the view that asked for it. Its body is `src/views/pull-request-detail/pull-request-detail-panel.ts`.
 */
const pullRequestPanelKind = {
  _tag: 'PanelKind',
  plugin: 'pr-cockpit',
  id: PULL_REQUEST_PANEL_KIND,
  title: 'Pull request',
  description: 'One pull request: its description, reviewers, labels, checks and what it needs next.',
  icon: 'pullRequest',
  multiple: true,
  params: PULL_REQUEST_PANEL_PARAMS,
  // One param tells two of these panels apart, so it holds the whole `host/owner/name#number`.
  instanceKey: PULL_REQUEST_PANEL_INSTANCE_KEY,
  // It opens from a row or a link naming the pull request, never bare from the palette or the launcher.
  needs: PULL_REQUEST_PANEL_NEEDS,
  opensIn: 'beside',
  keywords: 'pr code review merge checks github forge detail',
  source: { _tag: 'Island', module: 'pr-cockpit/ui/pull-request-detail', path: 'ui/pull-request-detail.js', style: 'ui/pull-request-detail.css' },
} satisfies UiContribution

/**
 * The Linked pull requests panel kind (`pr-cockpit.thread-pull-requests`): one thread's linked pull requests, one tab per
 * thread, opened beside the thread from the launcher icon in every thread header. Its body is
 * `src/views/thread-pull-requests/thread-pull-requests-panel.ts`.
 */
const threadPullRequestsPanelKind = {
  _tag: 'PanelKind',
  plugin: 'pr-cockpit',
  id: THREAD_PULL_REQUESTS_PANEL_KIND,
  title: 'Linked pull requests',
  description: 'The pull requests linked to a thread: found from its branch or linked by you, with where each stands.',
  icon: 'pullRequest',
  multiple: true,
  params: THREAD_PULL_REQUESTS_PANEL_PARAMS,
  instanceKey: THREAD_PULL_REQUESTS_PANEL_INSTANCE_KEY,
  // An icon at the end of every thread header opens it on that thread, beside the thread.
  threadLauncher: true,
  opensIn: 'beside',
  keywords: 'pr pull request thread branch link linked github forge',
  source: {
    _tag: 'Island',
    module: 'pr-cockpit/ui/thread-pull-requests',
    path: 'ui/thread-pull-requests.js',
    style: 'ui/thread-pull-requests.css',
  },
} satisfies UiContribution

/**
 * The thread list's row badge (`thread.row.badges`): the thread's current pull request, one island per row, all rows
 * following one badge feed. Its body is `src/views/thread-pull-request-badge/thread-pull-request-badge.ts`.
 */
const threadPullRequestBadgeSlotItem = {
  _tag: 'SlotItem',
  plugin: 'pr-cockpit',
  slot: 'thread.row.badges',
  id: THREAD_PULL_REQUEST_BADGE_SLOT_ITEM,
  title: 'Linked pull request',
  // Drawn only while PR Cockpit serves the feed every row follows.
  requires: [prCockpitThreadsPullRequestBadges.id],
  source: {
    _tag: 'Island',
    module: 'pr-cockpit/ui/thread-pull-request-badge',
    path: 'ui/thread-pull-request-badge.js',
    style: 'ui/thread-pull-request-badge.css',
  },
} satisfies UiContribution

/** Every UI contribution of PR Cockpit, in the order the plugin entry hands them to `contributeUi`. */
export const prCockpitUiContributions: ReadonlyArray<UiContribution> = [
  pullRequestsPanelKind,
  pullRequestsRailButton,
  pullRequestPanelKind,
  threadPullRequestsPanelKind,
  threadPullRequestBadgeSlotItem,
]
