import type { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { panelClasses, panelIcons, PanelParts } from '@notrecode/web-plugin/panel'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { SelectField, selectFieldClasses } from '@notrecode/web-plugin/select-field'
import { Option, Schema } from 'effect'
import { PullRequestListProblem } from '../../contracts/pull-request-list-contract.ts'
import type { RepositoryInScope } from '../../contracts/pull-request-list-contract.ts'
import type { ProjectRef } from '../../domain/forge-repository.ts'
import type { ForgeSignIn } from '../../domain/forge-sign-in.ts'
import { groupPullRequestsByInvolvement } from '../../domain/involvement-groups.ts'
import { PullRequestSort, sortPullRequests } from '../../domain/merge-readiness.ts'
import {
  AUTHOR_FILTER_ME,
  authorOfFilter,
  ChecksFilter,
  DraftFilter,
  matchesPullRequestFilters,
  ReviewFilter,
  sameAuthorFilter,
} from '../../domain/pull-request-filters.ts'
import type { AuthorFilter, InvolvementFilter, LabelFilter, PullRequestStateFilter } from '../../domain/pull-request-filters.ts'
import { pullRequestTargetOf } from '../../domain/pull-request-target.ts'
import type { PullRequestListEntry, ViewerInvolvement } from '../../domain/pull-request.ts'
import { ForgeSignInState } from '../components/forge-sign-in-state.ts'
import { PullRequestRow, pullRequestRowKey } from '../components/pull-request-row.ts'
import { css } from '../design/css.ts'
import { nextPullRequestListCursorOf, PullRequestListUnreadable, pullRequestListItemsOf } from '../queries/list-pull-requests.ts'
import type { PullRequestListPage, PullRequestListPages } from '../queries/list-pull-requests.ts'
import type { RemoteAnswer } from '../queries/remote-answer.ts'
import { RestoreFocusAfterRemount } from './focus-after-remount.ts'
import { PullRequestListPanelMessage } from './pull-request-list-panel-message.ts'
import { hasNonDefaultFilters, labelsOfParams, pullRequestFiltersOf, pullRequestListArgsKey } from './pull-request-list-params.ts'
import type { ListPullRequestsArgs, PullRequestListParams } from './pull-request-list-params.ts'
import { describePullRequestListProblem } from './pull-request-list-problems.ts'

type H = Html.H<PullRequestListPanelMessage>

export type PullRequestListAnswer = RemoteAnswer<PullRequestListPages, PullRequestListUnreadable>

export const PullRequestListMoreState = Schema.Union([
  Schema.TaggedStruct('Idle', {}),
  Schema.TaggedStruct('Loading', {}),
  Schema.TaggedStruct('Failed', { failure: PullRequestListUnreadable }),
])
export type PullRequestListMoreState = typeof PullRequestListMoreState.Type

export type PullRequestListMore =
  | { readonly _tag: 'End' }
  | { readonly _tag: 'Available' }
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Failed'; readonly error: PullRequestListUnreadable }

const styles = {
  searchForm: css.class({ display: 'flex', flex: '1 1 240px', minWidth: 0, maxWidth: '420px' }),
  searchInput: css.class({ maxWidth: 'none' }),
  filters: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, minWidth: 0 }),
  picker: css.class({ display: 'inline-flex', minWidth: 0, maxWidth: '220px' }),
  stale: css.class({ opacity: 0.6, transitionProperty: 'opacity', transitionDuration: 'base', transitionTimingFunction: 'out' }),
  groups: css.class({ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }),
  groupCount: css.class({ color: 'fg-subtle', fontSize: 'sm', fontVariantNumeric: 'tabular-nums' }),
  more: css.class({ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.75 }),
  banner: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.75,
    margin: 0,
    paddingBlock: 1.25,
    paddingInline: 1.5,
    borderRadius: 'md',
    backgroundColor: 'warning-subtle',
    color: 'warning-ink',
    fontSize: 'sm',
    overflowWrap: 'anywhere',
  }),
  bannerTitle: css.class({ margin: 0, fontSize: 'sm', fontWeight: 'medium' }),
  bannerList: css.class({ display: 'flex', flexDirection: 'column', gap: 0.5, margin: 0, paddingInlineStart: 2 }),
  bannerSubject: css.class({ fontWeight: 'medium' }),
}

const stateChoices: ReadonlyArray<{ readonly value: PullRequestStateFilter; readonly label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'merged', label: 'Merged' },
  { value: 'all', label: 'All' },
]
const involvementChoices: ReadonlyArray<{ readonly value: InvolvementFilter; readonly label: string }> = [
  { value: 'all', label: 'Everyone' },
  { value: 'authored', label: 'Authored' },
  { value: 'reviewing', label: 'Reviewing' },
]
const draftChoices: ReadonlyArray<{ readonly value: DraftFilter; readonly label: string }> = [
  { value: 'any', label: 'Drafts included' },
  { value: 'only', label: 'Drafts only' },
  { value: 'hide', label: 'No drafts' },
]
const reviewChoices: ReadonlyArray<{ readonly value: ReviewFilter; readonly label: string }> = [
  { value: 'any', label: 'Any review' },
  { value: 'approved', label: 'Approved' },
  { value: 'changes-requested', label: 'Changes requested' },
  { value: 'review-required', label: 'Review required' },
  { value: 'none', label: 'No review needed' },
]
const checksChoices: ReadonlyArray<{ readonly value: ChecksFilter; readonly label: string }> = [
  { value: 'any', label: 'Any checks' },
  { value: 'passing', label: 'Checks passing' },
  { value: 'failing', label: 'Checks failing' },
  { value: 'pending', label: 'Checks pending' },
  { value: 'none', label: 'No checks' },
]
/** “shown”: a sort ranks the pull requests loaded so far, and older or larger ones may still wait behind “Load more”. */
const sortChoices: ReadonlyArray<{ readonly value: PullRequestSort; readonly label: string }> = [
  { value: 'merge-readiness', label: 'Merge readiness' },
  { value: 'blocked-on-me', label: 'Blocked on me' },
  { value: 'recently-updated', label: 'Recently updated' },
  { value: 'newest', label: 'Newest shown' },
  { value: 'oldest', label: 'Oldest shown' },
  { value: 'largest', label: 'Largest shown' },
  { value: 'smallest', label: 'Smallest shown' },
]

const decodeDraft = Schema.decodeUnknownOption(DraftFilter)
const decodeReview = Schema.decodeUnknownOption(ReviewFilter)
const decodeChecks = Schema.decodeUnknownOption(ChecksFilter)
const decodeSort = Schema.decodeUnknownOption(PullRequestSort)

const EVERY_PROJECT = 'Every project'

const projectChoices = (projects: ReadonlyArray<ProjectRef>, picked: string) => {
  const known = picked === '' || projects.some(project => project.path === picked) ? projects : [...projects, { path: picked, name: picked }]
  return [{ value: '', label: EVERY_PROJECT }, ...known.map(project => ({ value: project.path, label: project.name }))]
}

const ToolbarSelect = (
  h: H,
  options: {
    readonly key: string
    readonly label: string
    readonly value: string
    readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>
    /** What the trigger says while the value is `''`: the page's select shows its placeholder then, not the option's label. */
    readonly placeholder?: string
    readonly onChange: (value: string) => PullRequestListPanelMessage | undefined
  },
) =>
  h.span.attr('data-pr-focus', options.key).children(
    SelectField(h, {
      key: options.key,
      props: {
        id: `pr-cockpit-${options.key}`,
        label: options.label,
        value: options.value,
        options: options.choices,
        ...(options.placeholder === undefined ? null : { placeholder: options.placeholder }),
      },
      onEmit: { Changed: ({ value }) => options.onChange(value) },
    }),
  )

const authorChoiceLabel = (author: AuthorFilter): string =>
  author === '' ? 'Any author' : sameAuthorFilter(author, AUTHOR_FILTER_ME) ? 'By me' : `By ${authorOfFilter(author).login}`

const labelChoiceLabel = (labels: LabelFilter): string => {
  const [first] = labels
  return first === undefined ? 'Any label' : labels.length === 1 ? first : `${labels.length} labels`
}

/** Looks like the selects beside it, and opens a dialog: these choices need a search. */
const PickerButton = (
  h: H,
  options: {
    readonly key: 'author' | 'labels'
    readonly label: string
    readonly text: string
    readonly names: string
    readonly open: PullRequestListPanelMessage
  },
) =>
  h.span
    .class(styles.picker)
    .attr('data-pr-focus', options.key)
    .children(
      h.button
        .attr('type', 'button')
        .class(selectFieldClasses.trigger)
        .attr('aria-haspopup', 'dialog')
        .attr('aria-label', `${options.label}: ${options.names}`)
        .attr('data-tip', options.names)
        .on('click', () => options.open)
        .children(
          h.span.class(selectFieldClasses.value).children(options.text),
          h.span.class(`${iconMasks.chevronDown} ${selectFieldClasses.chevron}`).attr('aria-hidden', 'true'),
        ),
    )

export const PullRequestListToolbar = (h: H, options: { readonly params: PullRequestListParams; readonly projects: ReadonlyArray<ProjectRef> }) => {
  const { params } = options
  const labels = labelsOfParams(params)
  return h.div
    .class(panelClasses.toolbar)
    .attr('data-pr-toolbar', '')
    .onMount(RestoreFocusAfterRemount({}))
    .children(
      h.form
        .class(styles.searchForm)
        .attr('role', 'search')
        .on('submit', () => PullRequestListPanelMessage.SubmittedSearch())
        .children(
          h.input
            .class(`${panelClasses.search} ${styles.searchInput}`)
            .attr('type', 'search')
            .attr('aria-label', 'Search pull requests')
            .attr('placeholder', 'Search number, title, repository, branch, author')
            .attr('data-pr-focus', 'search')
            .value(params.search)
            .on('input', ({ value }) => PullRequestListPanelMessage.UpdatedSearch({ search: value })),
        ),
      h.div.class(styles.filters).children(
        PanelParts.segmented(h, {
          label: 'State',
          value: params.state,
          options: stateChoices,
          onPick: value => PullRequestListPanelMessage.ClickedStateFilter({ state: stateChoices.find(choice => choice.value === value)?.value ?? 'open' }),
        }).attr('data-pr-focus', 'state'),
        PanelParts.segmented(h, {
          label: 'Involvement',
          value: params.involvement,
          options: involvementChoices,
          onPick: value =>
            PullRequestListPanelMessage.ClickedInvolvementFilter({ involvement: involvementChoices.find(choice => choice.value === value)?.value ?? 'all' }),
        }).attr('data-pr-focus', 'involvement'),
      ),
      h.div.class(styles.filters).children(
        ToolbarSelect(h, {
          key: 'project',
          label: 'Project',
          value: params.project,
          choices: projectChoices(options.projects, params.project),
          placeholder: EVERY_PROJECT,
          onChange: project => PullRequestListPanelMessage.ChangedProjectFilter({ project }),
        }),
        ToolbarSelect(h, {
          key: 'draft',
          label: 'Drafts',
          value: params.draft,
          choices: draftChoices,
          onChange: value => Option.getOrUndefined(Option.map(decodeDraft(value), draft => PullRequestListPanelMessage.ChangedDraftFilter({ draft }))),
        }),
        ToolbarSelect(h, {
          key: 'review',
          label: 'Review',
          value: params.review,
          choices: reviewChoices,
          onChange: value => Option.getOrUndefined(Option.map(decodeReview(value), review => PullRequestListPanelMessage.ChangedReviewFilter({ review }))),
        }),
        ToolbarSelect(h, {
          key: 'checks',
          label: 'Checks',
          value: params.checks,
          choices: checksChoices,
          onChange: value => Option.getOrUndefined(Option.map(decodeChecks(value), checks => PullRequestListPanelMessage.ChangedChecksFilter({ checks }))),
        }),
        PickerButton(h, {
          key: 'author',
          label: 'Author',
          text: authorChoiceLabel(params.author),
          names: authorChoiceLabel(params.author),
          open: PullRequestListPanelMessage.OpenedFilterPicker({ kind: 'authors' }),
        }),
        PickerButton(h, {
          key: 'labels',
          label: 'Labels',
          text: labelChoiceLabel(labels),
          names: labels.length === 0 ? labelChoiceLabel(labels) : labels.join(', '),
          open: PullRequestListPanelMessage.OpenedFilterPicker({ kind: 'labels' }),
        }),
        ToolbarSelect(h, {
          key: 'sort',
          label: 'Sort',
          value: params.sort,
          choices: sortChoices,
          onChange: value => Option.getOrUndefined(Option.map(decodeSort(value), sort => PullRequestListPanelMessage.ChangedSort({ sort }))),
        }),
      ),
    )
}

interface ListedPullRequests {
  readonly entries: ReadonlyArray<PullRequestListEntry>
  readonly repositories: ReadonlyArray<RepositoryInScope>
  readonly problems: ReadonlyArray<PullRequestListProblem>
  readonly receivedAtMillis: number
}

export type PullRequestListDisplay =
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Failed'; readonly error: PullRequestListUnreadable }
  | { readonly _tag: 'SignInRequired'; readonly forges: ReadonlyArray<ForgeSignIn> }
  | {
      readonly _tag: 'Listed'
      readonly listed: ListedPullRequests
      readonly more: PullRequestListMore
      readonly stale: boolean
      readonly refetchFailure: PullRequestListUnreadable | null
    }

const problemKey = Schema.encodeSync(Schema.fromJsonString(Schema.toCodecJson(PullRequestListProblem)))

const displayOfPages = (
  data: { readonly pages: ReadonlyArray<PullRequestListPage>; readonly items: ReadonlyArray<PullRequestListEntry> },
  more: PullRequestListMore,
  stale: boolean,
  refetchFailure: PullRequestListUnreadable | null,
): PullRequestListDisplay => {
  const first = data.pages[0]
  if (first !== undefined && first.answer._tag === 'SignInRequired') {
    return { _tag: 'SignInRequired', forges: first.answer.forges }
  }
  const answers = data.pages.flatMap(page => (page.answer._tag === 'Listed' ? [page.answer] : []))
  const problems = new Map(answers.flatMap(answer => answer.problems).map(problem => [problemKey(problem), problem]))
  return {
    _tag: 'Listed',
    listed: {
      entries: data.items,
      repositories: answers[0]?.repositories ?? [],
      problems: [...problems.values()],
      receivedAtMillis: first?.receivedAtMillis ?? 0,
    },
    more,
    stale,
    refetchFailure,
  }
}

const moreOf = (pages: ReadonlyArray<PullRequestListPage>, more: PullRequestListMoreState): PullRequestListMore => {
  const last = pages.at(-1)
  if (last === undefined || Option.isNone(nextPullRequestListCursorOf(last))) {
    return { _tag: 'End' }
  }
  switch (more._tag) {
    case 'Idle':
      return { _tag: 'Available' }
    case 'Loading':
      return { _tag: 'Loading' }
    case 'Failed':
      return { _tag: 'Failed', error: more.failure }
  }
}

const dataOf = (held: PullRequestListPages) => ({ pages: held.pages, items: pullRequestListItemsOf(held.pages) })

export const displayPullRequestList = (answer: PullRequestListAnswer, more: PullRequestListMoreState, args: ListPullRequestsArgs): PullRequestListDisplay => {
  const ours = (held: PullRequestListPages) => pullRequestListArgsKey(held.args) === pullRequestListArgsKey(args)
  switch (answer._tag) {
    case 'Initial':
      return { _tag: 'Loading' }
    case 'Success':
      return ours(answer.value)
        ? displayOfPages(dataOf(answer.value), moreOf(answer.value.pages, more), false, null)
        : displayOfPages(dataOf(answer.value), { _tag: 'End' }, true, null)
    case 'Failure':
      return answer.previous !== null && ours(answer.previous)
        ? displayOfPages(dataOf(answer.previous), moreOf(answer.previous.pages, more), false, answer.failure)
        : { _tag: 'Failed', error: answer.failure }
  }
}

export const visiblePullRequests = (listed: ListedPullRequests, params: PullRequestListParams): ReadonlyArray<PullRequestListEntry> => {
  const filters = pullRequestFiltersOf(params)
  return sortPullRequests(
    listed.entries.filter(entry => matchesPullRequestFilters(entry, filters)),
    params.sort,
  )
}

interface RowGroup {
  readonly involvement: ViewerInvolvement | null
  readonly title: string | null
  readonly entries: ReadonlyArray<PullRequestListEntry>
}

const rowGroupsOf = (entries: ReadonlyArray<PullRequestListEntry>, params: PullRequestListParams): ReadonlyArray<RowGroup> =>
  params.involvement === 'all' ? groupPullRequestsByInvolvement(entries) : [{ involvement: null, title: null, entries }]

const RowList = (h: H, entries: ReadonlyArray<PullRequestListEntry>, nowMillis: number, label: string) =>
  h.ul
    .class(panelClasses.list)
    .attr('aria-label', label)
    .children(
      entries.map(entry =>
        PullRequestRow(h, { entry, nowMillis, onOpen: PullRequestListPanelMessage.ClickedPullRequest({ pullRequest: pullRequestTargetOf(entry) }) }).key(
          pullRequestRowKey(entry),
        ),
      ),
    )

const RowGroups = (h: H, groups: ReadonlyArray<RowGroup>, nowMillis: number) =>
  h.div.class(styles.groups).children(
    groups.map(group =>
      group.title === null
        ? RowList(h, group.entries, nowMillis, 'Pull requests').key('all')
        : h.section
            .key(group.involvement ?? 'all')
            .class(panelClasses.section)
            .attr('aria-label', group.title)
            .attr('data-pr-group', group.involvement ?? 'all')
            .children(
              h.div
                .class(panelClasses.sectionHead)
                .children(h.h2.class(panelClasses.sectionTitle).children(group.title), h.span.class(styles.groupCount).children(String(group.entries.length))),
              RowList(h, group.entries, nowMillis, group.title),
            ),
    ),
  )

const EmptyList = (h: H, listed: ListedPullRequests, params: PullRequestListParams) => {
  const search = params.search.trim()
  if (listed.repositories.length === 0 && listed.problems.length === 0 && params.project === '') {
    return PanelParts.empty(h, {
      icon: panelIcons.box,
      title: 'No projects',
      text: 'Add a project to NOTREcode: its repositories’ pull requests show here.',
      marker: 'data-pr-empty',
    })
  }
  if (search !== '') {
    return PanelParts.empty(h, {
      icon: panelIcons.search,
      title: `Nothing matches “${search}”`,
      text: 'Try other words: a number, a title, a repository, a branch or an author.',
      action: { label: 'Clear search', onPress: PullRequestListPanelMessage.ClickedClearSearch() },
      marker: 'data-pr-empty',
    })
  }
  if (hasNonDefaultFilters(params)) {
    return PanelParts.empty(h, {
      icon: panelIcons.list,
      title: 'Nothing under these filters',
      action: { label: 'Reset filters', onPress: PullRequestListPanelMessage.ClickedResetFilters() },
      marker: 'data-pr-empty',
    })
  }
  return PanelParts.empty(h, {
    icon: panelIcons.check,
    title: 'No pull requests',
    text: 'Nothing is open in your projects’ repositories.',
    marker: 'data-pr-empty',
  })
}

const LoadMore = (h: H, more: PullRequestListMore) => {
  switch (more._tag) {
    case 'End':
      return false
    case 'Available':
      return h.div
        .class(styles.more)
        .children(
          h.button
            .attr('type', 'button')
            .class(buttonClasses.secondarySm)
            .on('click', PullRequestListPanelMessage.ClickedLoadMore())
            .children('Load more pull requests'),
        )
    case 'Loading':
      return h.div
        .class(styles.more)
        .children(
          h.button.attr('type', 'button').class(buttonClasses.secondarySm).attr('aria-busy', 'true').attr('aria-disabled', 'true').children('Loading more…'),
        )
    case 'Failed':
      return h.div
        .class(styles.more)
        .children(
          PanelParts.error(h, { message: `More pull requests could not be read: ${more.error.message}` }),
          h.button
            .attr('type', 'button')
            .class(buttonClasses.secondarySm)
            .on('click', PullRequestListPanelMessage.ClickedLoadMore())
            .children('Retry loading more'),
        )
  }
}

const ProblemsBanner = (h: H, problems: ReadonlyArray<PullRequestListProblem>, nowMillis: number) =>
  problems.length > 0 &&
  h.aside
    .class(styles.banner)
    .attr('aria-label', 'Not everything could be listed')
    .attr('data-pr-problems', String(problems.length))
    .children(
      h.p.class(styles.bannerTitle).children('Not everything could be listed'),
      h.ul.class(styles.bannerList).children(
        problems.map((problem, index) => {
          const line = describePullRequestListProblem(problem, nowMillis)
          return h.li
            .key(String(index))
            .attr('data-pr-problem', problem._tag)
            .children(
              h.span.class(styles.bannerSubject).children(`${line.subject}: `),
              line.text,
              line.hint !== null && ' ',
              line.hint !== null && PanelParts.inlineCode(h, line.hint),
            )
        }),
      ),
    )

export const LoadingRows = (h: H) => PanelParts.loading(h, { label: 'Loading pull requests', rows: 6, marker: 'data-pr-loading' })

export const PullRequestListContent = (h: H, options: { readonly display: PullRequestListDisplay; readonly params: PullRequestListParams }) => {
  const { display, params } = options
  switch (display._tag) {
    case 'Loading':
      return LoadingRows(h)
    case 'Failed':
      return PanelParts.error(h, {
        message: display.error.message,
        recovery: display.error.hint ?? 'Check that NOTREcode is reachable, then retry.',
        action: { label: 'Retry', onPress: PullRequestListPanelMessage.ClickedRetry() },
      })
    case 'SignInRequired':
      return ForgeSignInState(h, { forges: display.forges, onRetry: PullRequestListPanelMessage.ClickedRetry() })
    case 'Listed': {
      const visible = visiblePullRequests(display.listed, params)
      return h.div
        .class(`${styles.groups} ${display.stale ? styles.stale : ''}`)
        .attr('aria-busy', String(display.stale))
        .attr('data-pr-list', '')
        .children(
          display.refetchFailure !== null && PanelParts.error(h, { message: `The list could not be read again: ${display.refetchFailure.message}` }),
          visible.length === 0 ? EmptyList(h, display.listed, params) : RowGroups(h, rowGroupsOf(visible, params), display.listed.receivedAtMillis),
          LoadMore(h, display.more),
          ProblemsBanner(h, display.listed.problems, display.listed.receivedAtMillis),
        )
    }
  }
}

export const headerSummaryOf = (display: PullRequestListDisplay, params: PullRequestListParams): { readonly count?: number; readonly subtitle?: string } => {
  if (display._tag !== 'Listed') {
    return {}
  }
  const repositories = display.listed.repositories.length
  return {
    count: visiblePullRequests(display.listed, params).length,
    subtitle: `Across ${repositories} ${repositories === 1 ? 'repository' : 'repositories'} of your projects`,
  }
}
