/**
 * Test stand-in for `@notrecode/web-plugin/panel` (NOTREcode `packages/web-plugin/src/panel.ts` at 5996f265b). The
 * markup of `PanelParts` is copied as the host draws it (roles, labels, attributes and text), so a scene sees what the
 * page shows; the classes are names of their own, since the host's are folded from its own preset.
 */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

export const panelClasses = {
  page: 'panel-page',
  pageLane: 'panel-pageLane',
  column: 'panel-column',
  columnLane: 'panel-columnLane',
  header: 'panel-header',
  grip: 'panel-grip',
  heading: 'panel-heading',
  titleRow: 'panel-titleRow',
  leading: 'panel-leading',
  title: 'panel-title',
  count: 'panel-count',
  subtitle: 'panel-subtitle',
  actions: 'panel-actions',
  toolbar: 'panel-toolbar',
  filter: 'panel-filter',
  filterLabel: 'panel-filterLabel',
  segmented: 'panel-segmented',
  segment: 'panel-segment',
  check: 'panel-check',
  search: 'panel-search',
  field: 'panel-field',
  input: 'panel-input',
  section: 'panel-section',
  sectionHead: 'panel-sectionHead',
  sectionTitle: 'panel-sectionTitle',
  sectionNote: 'panel-sectionNote',
  note: 'panel-note',
  notice: 'panel-notice',
  list: 'panel-list',
  row: 'panel-row',
  rowStack: 'panel-rowStack',
  rowHead: 'panel-rowHead',
  rowMain: 'panel-rowMain',
  rowTitle: 'panel-rowTitle',
  rowMeta: 'panel-rowMeta',
  rowAside: 'panel-rowAside',
  rowActions: 'panel-rowActions',
  mono: 'panel-mono',
  cards: 'panel-cards',
  card: 'panel-card',
  chips: 'panel-chips',
  chip: 'panel-chip',
  chipAccent: 'panel-chipAccent',
  chipSuccess: 'panel-chipSuccess',
  chipWarning: 'panel-chipWarning',
  chipDanger: 'panel-chipDanger',
  empty: 'panel-empty',
  emptyIcon: 'panel-emptyIcon',
  emptyTitle: 'panel-emptyTitle',
  emptyText: 'panel-emptyText',
  error: 'panel-error',
  errorRecovery: 'panel-errorRecovery',
  unknown: 'panel-unknown',
  unknownDot: 'panel-unknownDot',
  skeleton: 'panel-skeleton',
  skeletonBar: 'panel-skeletonBar',
  code: 'panel-code',
} as const

export const panelIcons = {
  inbox: 'panel-icon-inbox',
  list: 'panel-icon-list',
  clock: 'panel-icon-clock',
  users: 'panel-icon-users',
  check: 'panel-icon-check',
  search: 'panel-icon-search',
  xCircle: 'panel-icon-x-circle',
  branch: 'panel-icon-branch',
  bolt: 'panel-icon-bolt',
  box: 'panel-icon-box',
} as const

interface HeaderOptions<C extends View.Children<unknown>> {
  readonly title: string
  readonly count?: number | undefined
  readonly subtitle?: string | undefined
  readonly leading?: C
  readonly actions?: C
  readonly level?: 1 | 2
}

interface EmptyOptions<M> {
  readonly icon?: string
  readonly title: string
  readonly text?: string | undefined
  readonly action?: { readonly label: string; readonly onPress: M } | undefined
  readonly marker?: string
}

interface ErrorOptions<M> {
  readonly message: string
  readonly id?: string
  readonly recovery?: string | undefined
  readonly action?: { readonly label: string; readonly onPress: M } | undefined
}

interface SegmentedOptions<M> {
  readonly label: string
  readonly value: string
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>
  readonly onPick: (value: string) => M
  readonly marker?: string
}

export class PanelParts {
  static readonly header = <M, C extends View.Children<M>>(h: Html.H<M>, options: HeaderOptions<C>) =>
    h.header
      .attr('data-panel-header', '')
      .class(panelClasses.header)
      .children(
        h.span.class(panelClasses.grip).attr('data-grip', 'tab').attr('aria-hidden', 'true'),
        h.div
          .class(panelClasses.heading)
          .children(
            h.div
              .class(panelClasses.titleRow)
              .children(
                !(options.leading === undefined || options.leading.length === 0) && h.span.class(panelClasses.leading).children(options.leading),
                (options.level === 2 ? h.h2 : h.h1).attr('data-panel-title', '').class(panelClasses.title).children(options.title),
                options.count !== undefined && h.span.attr('data-panel-count', String(options.count)).class(panelClasses.count).children(String(options.count)),
              ),
            !(options.subtitle === undefined || options.subtitle === '') && h.p.class(panelClasses.subtitle).children(options.subtitle),
          ),
        !(options.actions === undefined || options.actions.length === 0) && h.div.class(panelClasses.actions).children(options.actions),
      )

  static readonly empty = <M>(h: Html.H<M>, options: EmptyOptions<M>) =>
    h.div
      .attr(options.marker ?? 'data-panel-empty', '')
      .class(panelClasses.empty)
      .children(
        h.span
          .attr('aria-hidden', 'true')
          .class(panelClasses.emptyIcon)
          .children(h.span.class(options.icon ?? panelIcons.inbox)),
        h.p.class(panelClasses.emptyTitle).children(options.title),
        !(options.text === undefined || options.text === '') && h.p.class(panelClasses.emptyText).children(options.text),
        options.action !== undefined && h.button.attr('type', 'button').on('click', options.action.onPress).children(options.action.label),
      )

  static readonly error = <M>(h: Html.H<M>, options: ErrorOptions<M>) =>
    options.recovery === undefined
      ? h.p.attr('role', 'alert').attr('id', options.id).class(panelClasses.error).children(options.message)
      : h.div
          .attr('role', 'alert')
          .attr('id', options.id)
          .class(panelClasses.error)
          .children(
            h.p.attr('data-panel-error-message', '').class(panelClasses.emptyTitle).children(options.message),
            h.p.attr('data-panel-error-recovery', '').class(panelClasses.errorRecovery).children(options.recovery),
            options.action !== undefined && h.button.attr('type', 'button').on('click', options.action.onPress).children(options.action.label),
          )

  static readonly inlineCode = <M>(h: Pick<Html.H<M>, 'code'>, text: string) =>
    text
      .split(/(`[^`]+`)/u)
      .filter(piece => piece !== '')
      .map(piece => (piece.length > 2 && piece.startsWith('`') && piece.endsWith('`') ? h.code.class(panelClasses.code).children(piece.slice(1, -1)) : piece))

  static readonly loading = <M>(h: Html.H<M>, options: { readonly label: string; readonly rows?: number; readonly marker?: string }) =>
    h.div
      .attr('aria-busy', 'true')
      .attr('aria-label', options.label)
      .attr('role', 'status')
      .attr(options.marker ?? 'data-panel-loading', '')
      .class(panelClasses.skeleton)
      .children(Array.from({ length: options.rows ?? 3 }, (_, index) => h.span.key(String(index)).class(panelClasses.skeletonBar)))

  static readonly segmented = <M>(h: Html.H<M>, options: SegmentedOptions<M>) =>
    h.div
      .attr('role', 'group')
      .attr('aria-label', options.label)
      .class(panelClasses.segmented)
      .children(
        options.options.map(option =>
          h.button
            .key(option.value === '' ? '(all)' : option.value)
            .attr('type', 'button')
            .attr('aria-pressed', String(option.value === options.value))
            .attr(options.marker ?? 'data-segment', option.value)
            .class(panelClasses.segment)
            .on('click', options.onPick(option.value))
            .children(option.label),
        ),
      )
}
