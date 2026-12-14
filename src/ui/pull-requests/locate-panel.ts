import { Mount } from '@effect/ui'
import { Effect } from 'effect'

/**
 * Whether the Pull requests panel is drawn in a sidebar rather than the main area. The list is a full view: in a 240 px
 * sidebar its toolbar of filters stacks and its rows cut their titles. A tab of it can still sit there: an older PR
 * Cockpit offered the kind a left rail tab (`PanelKind.rail`), and the layout keeps a placed tab after the kind stops
 * asking for one, so a press on that tab shows the panel in the sidebar (the page's rail press only activates the tab;
 * it never reads `opensIn`). The panel reads where it is drawn as it mounts, and moves itself to the main area when it
 * is in a sidebar (pull-request-list-panel.ts).
 *
 * NOTREcode draws each sidebar's panes inside an element marked `data-wb-dock` (`left` or `right`), the mark its own
 * panel design keys sidebar styles on (`'[data-wb-dock] &'` in `@notrecode/web-plugin/panel`); the host tells an island
 * nothing else about where it is drawn. A phone draws no sidebar.
 */
export const LocatePanel = Mount.make('LocatePanel', { args: {} }, (page: HTMLElement) =>
  Effect.sync(() => ({ inSidebar: page.closest('[data-wb-dock]') !== null })),
)
