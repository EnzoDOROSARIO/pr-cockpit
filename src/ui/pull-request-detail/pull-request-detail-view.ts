import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { panelClasses, panelIcons, PanelParts } from '@notrecode/web-plugin/panel'
import type { PullRequestChecksOutput } from '../../../plugin/contracts/pull-request-checks-contract.ts'
import type { PullRequestLinkedThreadsOutput } from '../../../plugin/contracts/pull-request-linked-threads-contract.ts'
import type { PullRequestDetailOutput } from '../../../plugin/contracts/pull-request-detail-contract.ts'
import type { ForgeCapabilities, MergeMethod, PermittedPullRequestActions } from '../../../plugin/domain/forge-capabilities.ts'
import { permittedPullRequestActions } from '../../../plugin/domain/forge-capabilities.ts'
import type { ForgeSignIn } from '../../../plugin/domain/forge-sign-in.ts'
import { countChecksByStanding, sortChecksFailingFirst } from '../../../plugin/domain/pull-request-checks.ts'
import type { PullRequestCheck, PullRequestChecks } from '../../../plugin/domain/pull-request-checks.ts'
import type { PullRequestDetail, PullRequestReviewer } from '../../../plugin/domain/pull-request-detail.ts'
import type { ChecksState } from '../../../plugin/domain/pull-request.ts'
import type { LinkedThread } from '../../../plugin/domain/thread-pull-request-link.ts'
import { ForgeSignInState } from '../components/forge-sign-in-state.ts'
import { LinkedText } from '../components/linked-text.ts'
import { AuthorMark, ChangeSize, LabelChips } from '../components/pull-request-meta.ts'
import {
  CheckStatusIcon,
  ChecksStateIcon,
  conflictLabelOf,
  pullRequestDisplayState,
  PullRequestStateIcon,
  pullRequestStateLabel,
  pullRequestStateTones,
  ReviewerStateIcon,
  reviewerStateLabel,
} from '../components/pull-request-status-icons.ts'
import { pullRequestStatusLine } from '../components/pull-request-status-line.ts'
import type { PullRequestStatusLine } from '../components/pull-request-status-line.ts'
import { RefreshButton } from '../components/refresh-button.ts'
import { RelativeTime } from '../components/relative-time.ts'
import { css } from '../design/css.ts'
import { handoffButtonText, pullRequestActionControlOf } from '../pull-request-actions/pull-request-action-state.ts'
import type { HandoffThread, MergeDialogState, PullRequestActionControl, PullRequestActionState } from '../pull-request-actions/pull-request-action-state.ts'
import { MergePullRequestDialog, PullRequestActionPlace } from '../pull-request-actions/pull-request-action-view.ts'
import type { PullRequestChecksPage, PullRequestChecksUnreadable } from '../queries/get-pull-request-checks.ts'
import type { PullRequestDetailPage, PullRequestDetailUnreadable } from '../queries/get-pull-request-detail.ts'
import type { PullRequestLinkedThreadsUnreadable } from '../queries/list-pull-request-linked-threads.ts'
import type { RemoteAnswer } from '../queries/remote-answer.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'

/**
 * The Pull request panel's view, as view functions over what the panel holds: the detail, checks and linked threads it read
 * and its own Model. The panel (pull-request-detail-panel.ts) draws the page from them; everything here is pure.
 */

type H = Html.H<PullRequestDetailPanelMessage>

/** The detail as the panel holds it (`model.detail`). */
export type PullRequestDetailResult = RemoteAnswer<PullRequestDetailPage, PullRequestDetailUnreadable>

/** The checks as the panel holds them (`model.checks`). */
export type PullRequestChecksResult = RemoteAnswer<PullRequestChecksPage, PullRequestChecksUnreadable>

/** The linked threads as the panel holds them (`model.linkedThreads`). */
export type PullRequestLinkedThreadsResult = RemoteAnswer<PullRequestLinkedThreadsOutput, PullRequestLinkedThreadsUnreadable>

/** A found pull request, as the content shows it. */
export interface FoundPullRequest {
  readonly detail: PullRequestDetail
  readonly forgeName: string
  readonly capabilities: ForgeCapabilities
  /** When the answer reached the page: ages are measured from it. */
  readonly receivedAtMillis: number
}

/** What the panel's content shows for its params and the detail it holds. */
export type PullRequestDetailDisplay =
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'NoPullRequest' }
  | { readonly _tag: 'SignInRequired'; readonly forge: ForgeSignIn }
  | { readonly _tag: 'NotFound'; readonly message: string }
  | { readonly _tag: 'Failed'; readonly message: string }
  | {
      readonly _tag: 'Found'
      readonly found: FoundPullRequest
      /** A later read failed; what shows is the last that loaded. */
      readonly refetchFailure: string | null
    }

/** A detail answer as what the content shows. */
const displayOfAnswer = (answer: PullRequestDetailOutput, receivedAtMillis: number): PullRequestDetailDisplay => {
  switch (answer._tag) {
    case 'Found':
      return {
        _tag: 'Found',
        found: { detail: answer.detail, forgeName: answer.forgeName, capabilities: answer.capabilities, receivedAtMillis },
        refetchFailure: null,
      }
    case 'SignInRequired':
      return {
        _tag: 'SignInRequired',
        forge: { host: answer.host, forgeName: answer.forgeName, reason: answer.reason, message: answer.message, hint: answer.hint },
      }
    case 'NotFound':
      return { _tag: 'NotFound', message: answer.message }
    case 'UnsupportedHost':
      return { _tag: 'Failed', message: answer.message }
    case 'ForgeRequestFailed':
      return { _tag: 'Failed', message: `${answer.forgeName} could not be read: ${answer.message}` }
  }
}

/** Works out what the content shows: the pull request (the last one while a read failed), a state, or the skeleton. */
export const displayPullRequestDetail = (options: {
  readonly restored: boolean
  readonly hasTarget: boolean
  readonly result: PullRequestDetailResult
}): PullRequestDetailDisplay => {
  if (!options.restored) {
    return { _tag: 'Loading' }
  }
  if (!options.hasTarget) {
    return { _tag: 'NoPullRequest' }
  }
  const { result } = options
  switch (result._tag) {
    case 'Initial':
      return { _tag: 'Loading' }
    case 'Success':
      return displayOfAnswer(result.value.answer, result.value.receivedAtMillis)
    case 'Failure': {
      const { message } = result.failure
      if (result.previous === null) {
        return { _tag: 'Failed', message }
      }
      const display = displayOfAnswer(result.previous.answer, result.previous.receivedAtMillis)
      return display._tag === 'Found' ? { ...display, refetchFailure: message } : { _tag: 'Failed', message }
    }
  }
}

/** The tab title for a detail answer (`#7 Add the merge queue`) once it finds the pull request, `null` otherwise. */
export const tabTitleOf = (page: PullRequestDetailPage): string | null =>
  page.answer._tag === 'Found' ? `#${page.answer.detail.number} ${page.answer.detail.title}` : null

/** The checks as the panel shows them: loading, the checks with when they arrived, or why they could not be read. */
export type ChecksDisplay =
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Found'; readonly checks: PullRequestChecks; readonly receivedAtMillis: number }
  | { readonly _tag: 'Failed'; readonly message: string }

const checksFailureMessage = (answer: Exclude<PullRequestChecksOutput, { readonly _tag: 'Found' }>): string => {
  switch (answer._tag) {
    case 'SignInRequired':
      return `${answer.message} ${answer.hint}`
    case 'NotFound':
    case 'UnsupportedHost':
      return answer.message
    case 'ForgeRequestFailed':
      return `${answer.forgeName} could not be read: ${answer.message}`
  }
}

/** One checks answer as what the checks section shows. */
const checksDisplayOfPage = (page: { readonly answer: PullRequestChecksOutput; readonly receivedAtMillis: number }): ChecksDisplay =>
  page.answer._tag === 'Found'
    ? { _tag: 'Found', checks: page.answer.checks, receivedAtMillis: page.receivedAtMillis }
    : { _tag: 'Failed', message: checksFailureMessage(page.answer) }

/** Works out what the checks section shows; the last checks that loaded stay while a later read fails. */
export const displayPullRequestChecks = (result: PullRequestChecksResult): ChecksDisplay => {
  switch (result._tag) {
    case 'Initial':
      return { _tag: 'Loading' }
    case 'Success':
      return checksDisplayOfPage(result.value)
    case 'Failure':
      return result.previous === null ? { _tag: 'Failed', message: result.failure.message } : checksDisplayOfPage(result.previous)
  }
}

/** The threads linked to the pull request, most recently linked first; none while they load or could not be read. */
export const linkedThreadsOf = (result: PullRequestLinkedThreadsResult): ReadonlyArray<LinkedThread> => {
  switch (result._tag) {
    case 'Initial':
      return []
    case 'Success':
      return result.value.threads
    case 'Failure':
      return result.previous?.threads ?? []
  }
}

/** Where a found pull request's actions stand: its status line, what the viewer may do, the control it gets, and the thread a hand-over goes to. */
export interface DetailActionFacts {
  readonly status: PullRequestStatusLine
  readonly permitted: PermittedPullRequestActions
  readonly control: PullRequestActionControl
  /** The most recently linked thread; `null` when no thread links the pull request. */
  readonly handoff: HandoffThread | null
}

/**
 * Works out a found pull request's actions: the status line on the newest checks rollup, the forge's capabilities
 * narrowed by the viewer's permissions and the repository's merge methods, the control (`pullRequestActionControlOf`),
 * and the most recently linked thread as Fix checks and Resolve conflicts' target. The view and `update` both read it.
 */
export const detailActionFactsOf = (found: FoundPullRequest, checksRollup: ChecksState, linkedThreads: ReadonlyArray<LinkedThread>): DetailActionFacts => {
  const { detail } = found
  const permitted = permittedPullRequestActions(found.capabilities, detail.merge)
  const status = pullRequestStatusLine(detail, permitted, checksRollup)
  const [newest] = linkedThreads
  const handoff = newest === undefined ? null : { threadId: newest.threadId, title: newest.title, linkedCount: linkedThreads.length }
  return { status, permitted, control: pullRequestActionControlOf({ status, mergeStatus: detail.merge.status, headSha: detail.headSha, handoff }), handoff }
}

/** The checks rollup the status line reads: the checks answer's, which refreshes more often than the detail's own. */
export const newestChecksRollupOf = (detail: PullRequestDetail, checks: ChecksDisplay): ChecksState =>
  checks._tag === 'Found' ? checks.checks.rollup : detail.checksState

const styles = {
  content: css.class({ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }),
  facts: css.class({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 1.25,
    rowGap: 0.5,
    margin: 0,
    color: 'fg-muted',
    fontSize: 'sm',
    minWidth: 0,
  }),
  number: css.class({ fontFamily: 'mono', fontVariantNumeric: 'tabular-nums', fontWeight: 'medium' }),
  stateLabel: css.class({ fontWeight: 'medium' }),
  branches: css.class({ fontFamily: 'mono', fontSize: 'xs', overflowWrap: 'anywhere' }),
  conflict: css.class({
    display: 'flex',
    alignItems: 'center',
    gap: 0.75,
    margin: 0,
    paddingBlock: 1,
    paddingInline: 1.5,
    borderRadius: 'md',
    backgroundColor: 'danger-subtle',
    color: 'danger-ink',
    fontSize: 'sm',
    fontWeight: 'medium',
  }),
  links: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }),
  linkIcon: css.class({ marginInlineEnd: 0.5 }),
  copyNote: css.class({ color: 'fg-muted', fontSize: 'sm' }),
  description: css.class({ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 'sm', lineHeight: 'base' }),
  quiet: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
  reviewers: css.class({ display: 'flex', flexDirection: 'column', gap: 0.75, margin: 0, padding: 0, listStyle: 'none' }),
  reviewer: css.class({ display: 'flex', alignItems: 'center', gap: 1, fontSize: 'sm', minWidth: 0 }),
  reviewerState: css.class({ display: 'inline-flex', alignItems: 'center', gap: 0.5, marginInlineStart: 'auto', color: 'fg-muted', flex: 'none' }),
  rollup: css.class({ display: 'flex', alignItems: 'center', gap: 0.75, margin: 0, fontSize: 'sm' }),
  checks: css.class({ display: 'flex', flexDirection: 'column', margin: 0, padding: 0, listStyle: 'none' }),
  check: css.class({
    display: 'flex',
    alignItems: 'center',
    gap: 1,
    minWidth: 0,
    paddingBlock: 0.75,
    fontSize: 'sm',
    '& + &': { borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'border' },
  }),
  checkName: css.class({ flex: '1 1 0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
  checkWorkflow: css.class({ color: 'fg-muted' }),
  checkTime: css.class({ flex: 'none', color: 'fg-subtle', fontSize: 'xs', fontVariantNumeric: 'tabular-nums' }),
}

/** One section of the summary (`section[data-pr-section]`): a level-2 heading and what it holds. */
const Section = <C extends View.Children<PullRequestDetailPanelMessage>>(
  h: H,
  options: { readonly key: string; readonly title: string; readonly children: C },
) =>
  h.section
    .class(panelClasses.section)
    .attr('aria-label', options.title)
    .attr('data-pr-section', options.key)
    .children(h.div.class(panelClasses.sectionHead).children(h.h2.class(panelClasses.sectionTitle).children(options.title)), options.children)

/** The facts under the title: repository, `#number` in its state's colour, the state, author, update; branches and size. */
const HeaderFacts = (h: H, found: FoundPullRequest) => {
  const { detail } = found
  const state = pullRequestDisplayState(detail)
  return h.div.children(
    h.p
      .class(styles.facts)
      .attr('data-pr-facts', '')
      .children(
        h.span.attr('data-pr-repository', '').children(`${detail.repository.owner}/${detail.repository.name}`),
        h.span.class(`${styles.number} ${pullRequestStateTones[state]}`).attr('data-pr-number', String(detail.number)).children(`#${detail.number}`),
        h.span.class(`${styles.stateLabel} ${pullRequestStateTones[state]}`).attr('data-pr-state', state).children(pullRequestStateLabel(state)),
        AuthorMark(h, detail.author),
        RelativeTime(h, { atMillis: detail.updatedAt.epochMilliseconds, nowMillis: found.receivedAtMillis, verb: 'Updated' }),
      ),
    h.p.class(styles.facts).children(
      h.span
        .class(styles.branches)
        .attr('aria-label', `Merging ${detail.headBranch} into ${detail.baseBranch}`)
        .attr('data-pr-branches', '')
        .children(
          `${detail.baseBranch} ← ${detail.isCrossRepository && detail.headRepositoryOwner !== null ? `${detail.headRepositoryOwner}:` : ''}${detail.headBranch}`,
        ),
      detail.changeSize !== null &&
        h.span
          .attr('data-pr-files-changed', String(detail.changeSize.changedFiles))
          .children(`${detail.changeSize.changedFiles} ${detail.changeSize.changedFiles === 1 ? 'file' : 'files'} changed`),
      ChangeSize(h, detail.changeSize),
    ),
  )
}

/** The links row: open the pull request on its forge, copy its address, and what the last copy did. */
const PullRequestLinks = (h: H, found: FoundPullRequest, linkCopy: 'idle' | 'copied' | 'failed') =>
  h.div.class(styles.links).children(
    h.a
      .class(buttonClasses.secondarySm)
      .attr('href', found.detail.url)
      .attr('target', '_blank')
      .attr('rel', 'noreferrer')
      .attr('data-pr-open-on-forge', '')
      .children(h.span.class(`${iconMasks.globe} ${styles.linkIcon}`).attr('aria-hidden', 'true'), `Open on ${found.forgeName}`),
    h.button
      .attr('type', 'button')
      .class(buttonClasses.secondarySm)
      .on('click', PullRequestDetailPanelMessage.ClickedCopyLink({ url: found.detail.url }))
      .children(h.span.class(`${iconMasks.copy} ${styles.linkIcon}`).attr('aria-hidden', 'true'), 'Copy link'),
    h.span
      .class(styles.copyNote)
      .attr('role', 'status')
      .children(linkCopy === 'copied' ? 'Link copied' : linkCopy === 'failed' ? 'Could not copy the link: select it in your browser and copy it.' : ''),
  )

const DescriptionSection = (h: H, body: string) =>
  Section(h, {
    key: 'description',
    title: 'Description',
    children: [
      body.trim() === ''
        ? h.p.class(styles.quiet).children('No description provided.')
        : h.p.class(styles.description).attr('data-pr-description', '').children(LinkedText(h, body)),
    ],
  })

const ReviewerRow = (h: H, reviewer: PullRequestReviewer) =>
  h.li
    .key(`${reviewer.kind}:${reviewer.login}`)
    .class(styles.reviewer)
    .attr('data-pr-reviewer', reviewer.login)
    .children(
      reviewer.kind === 'team' ? h.span.attr('data-pr-team', '').children(reviewer.login) : AuthorMark(h, { login: reviewer.login, avatarUrl: '' }),
      h.span.class(styles.reviewerState).children(ReviewerStateIcon(h, reviewer.state), reviewerStateLabel(reviewer.state)),
    )

const ReviewersSection = (h: H, reviewers: ReadonlyArray<PullRequestReviewer>) =>
  Section(h, {
    key: 'reviewers',
    title: 'Reviewers',
    children: [
      reviewers.length === 0
        ? h.p.class(styles.quiet).children('No reviewers yet.')
        : h.ul
            .class(styles.reviewers)
            .attr('aria-label', 'Reviewers')
            .children(reviewers.map(reviewer => ReviewerRow(h, reviewer))),
    ],
  })

const LabelsSection = (h: H, detail: PullRequestDetail) =>
  Section(h, {
    key: 'labels',
    title: 'Labels',
    children: [detail.labels.length === 0 ? h.p.class(styles.quiet).children('No labels.') : LabelChips(h, detail.labels, detail.labels.length)],
  })

/** The rollup line: "2 failing, 1 in progress, 8 successful, 1 skipped", after the rollup's own icon. */
export const describeChecksRollup = (checks: ReadonlyArray<PullRequestCheck>): string => {
  if (checks.length === 0) {
    return 'No checks have reported on the head commit yet.'
  }
  const counts = countChecksByStanding(checks)
  return [
    counts.failing > 0 && `${counts.failing} failing`,
    counts.waiting > 0 && `${counts.waiting} in progress`,
    counts.passing > 0 && `${counts.passing} successful`,
    counts.skipped > 0 && `${counts.skipped} skipped`,
  ]
    .filter(part => part !== false)
    .join(', ')
}

/** One check: its status icon, `workflow / name` (a link to its page), whether it is required, when it finished or started. */
const CheckRow = (h: H, check: PullRequestCheck, nowMillis: number, index: number) => {
  const name = [check.workflow !== null && h.span.class(styles.checkWorkflow).children(`${check.workflow} / `), check.name]
  const finished = check.completedAt === null ? null : check.completedAt.epochMilliseconds
  const started = check.startedAt === null ? null : check.startedAt.epochMilliseconds
  return h.li
    .key(`${index}:${check.workflow ?? ''}/${check.name}`)
    .class(styles.check)
    .attr('data-pr-check', check.name)
    .children(
      CheckStatusIcon(h, check.status),
      check.detailsUrl === null
        ? h.span.class(styles.checkName).children(name)
        : h.a.class(styles.checkName).attr('href', check.detailsUrl).attr('target', '_blank').attr('rel', 'noreferrer').children(name),
      check.isRequired === true && h.span.class(panelClasses.chip).attr('data-pr-required', '').children('Required'),
      h.span
        .class(styles.checkTime)
        .children(
          finished !== null
            ? RelativeTime(h, { atMillis: finished, nowMillis, verb: 'Finished' })
            : started !== null && RelativeTime(h, { atMillis: started, nowMillis, verb: 'Started' }),
        ),
    )
}

const ChecksSection = (h: H, display: ChecksDisplay) =>
  Section(h, {
    key: 'checks',
    title: 'Checks',
    children: [
      display._tag === 'Loading' && PanelParts.loading(h, { label: 'Loading checks', rows: 3, marker: 'data-pr-checks-loading' }),
      display._tag === 'Failed' && PanelParts.error(h, { message: `The checks could not be read: ${display.message}` }),
      display._tag === 'Found' &&
        h.p
          .class(styles.rollup)
          .attr('data-pr-checks-rollup', display.checks.rollup)
          .children(ChecksStateIcon(h, display.checks.rollup), describeChecksRollup(display.checks.checks)),
      display._tag === 'Found' &&
        display.checks.checks.length > 0 &&
        h.ul
          .class(styles.checks)
          .attr('aria-label', 'Checks')
          .children(sortChecksFailingFirst(display.checks.checks).map((check, index) => CheckRow(h, check, display.receivedAtMillis, index))),
    ],
  })

const CommentsSection = (h: H, detail: PullRequestDetail) =>
  Section(h, {
    key: 'comments',
    title: 'Comments',
    children: [
      h.p
        .class(styles.quiet)
        .attr('data-pr-comment-count', String(detail.commentCount))
        .children(
          `${detail.commentCount === 0 ? 'No' : detail.commentCount} ${detail.commentCount === 1 ? 'comment' : 'comments'} on the conversation, ${detail.commitCount} ${detail.commitCount === 1 ? 'commit' : 'commits'}`,
        ),
    ],
  })

/** What the content of a found pull request draws besides the pull request: the panel's own state, the checks and the linked threads. */
export interface FoundPullRequestOptions {
  readonly found: FoundPullRequest
  readonly checks: ChecksDisplay
  readonly linkedThreads: ReadonlyArray<LinkedThread>
  readonly refreshing: boolean
  readonly refreshFailure: string | null
  readonly refetchFailure: string | null
  readonly linkCopy: 'idle' | 'copied' | 'failed'
  readonly action: PullRequestActionState
  readonly mergeDialog: MergeDialogState | null
}

/** The messages of the action place and the merge dialog. */
const actionMessages = {
  clickedReadyForReview: PullRequestDetailPanelMessage.ClickedReadyForReview(),
  clickedMerge: PullRequestDetailPanelMessage.ClickedMerge(),
  clickedFixChecks: PullRequestDetailPanelMessage.ClickedFixChecks(),
  clickedResolveConflicts: PullRequestDetailPanelMessage.ClickedResolveConflicts(),
  clickedRetry: PullRequestDetailPanelMessage.ClickedRetryPullRequestAction(),
  clickedReviewNewCommits: PullRequestDetailPanelMessage.ClickedReviewNewCommits(),
}
const mergeDialogMessages = {
  requestedClose: PullRequestDetailPanelMessage.RequestedCloseMergeDialog(),
  selectedMethod: (method: MergeMethod) => PullRequestDetailPanelMessage.SelectedMergeMethod({ method }),
  submitted: PullRequestDetailPanelMessage.SubmittedMergeForm(),
}

/**
 * A found pull request: the header (state icon, title, Refresh) and its facts, the conflict notice, the action place
 * (Ready for review, Merge, Fix checks, Resolve conflicts, or the status line's words), the links, then Description,
 * Reviewers, Labels, Checks and Comments; and the merge dialog while it is open.
 */
const FoundPullRequestContent = (h: H, options: FoundPullRequestOptions) => {
  const { detail } = options.found
  const facts = detailActionFactsOf(options.found, newestChecksRollupOf(detail, options.checks), options.linkedThreads)
  const conflict = conflictLabelOf(detail)
  return [
    PanelParts.header(h, {
      title: detail.title,
      leading: [PullRequestStateIcon(h, detail)],
      actions: [RefreshButton(h, { refreshing: options.refreshing, onPress: PullRequestDetailPanelMessage.ClickedRefresh() })],
    }),
    h.div.class(styles.content).children(
      HeaderFacts(h, options.found),
      options.refreshFailure !== null && PanelParts.error(h, { message: `Refresh failed: ${options.refreshFailure}` }),
      options.refetchFailure !== null && PanelParts.error(h, { message: `The pull request could not be read again: ${options.refetchFailure}` }),
      conflict !== null &&
        h.p
          .class(styles.conflict)
          .attr('role', 'note')
          .attr('data-pr-conflict', '')
          .children(h.span.class(iconMasks.alert).attr('aria-hidden', 'true'), conflict),
      PullRequestActionPlace(h, {
        status: facts.status,
        control: facts.control,
        handoff: (facts.control === 'fix' || facts.control === 'resolve') && facts.handoff !== null ? handoffButtonText(facts.control, facts.handoff) : null,
        state: options.action,
        messages: actionMessages,
      }),
      PullRequestLinks(h, options.found, options.linkCopy),
      DescriptionSection(h, detail.body),
      ReviewersSection(h, detail.reviewers),
      LabelsSection(h, detail),
      ChecksSection(h, options.checks),
      CommentsSection(h, detail),
    ),
    options.mergeDialog !== null && MergePullRequestDialog(h, { id: 'pull-request-merge', dialog: options.mergeDialog, messages: mergeDialogMessages }),
  ]
}

/** The header of a pull request not shown yet: the kind's title and Refresh. */
const PlainHeader = (h: H, refreshing: boolean) =>
  PanelParts.header(h, {
    title: 'Pull request',
    actions: [RefreshButton(h, { refreshing, onPress: PullRequestDetailPanelMessage.ClickedRefresh() })],
  })

/** The skeleton of a pull request that is coming. */
export const LoadingPullRequest = (h: H) => PanelParts.loading(h, { label: 'Loading the pull request', rows: 8, marker: 'data-pr-loading' })

/** What the panel draws inside its lane: the found pull request, or the state its params and its read of the detail are in. */
export const PullRequestDetailContent = (
  h: H,
  options: Omit<FoundPullRequestOptions, 'found' | 'refetchFailure'> & { readonly display: PullRequestDetailDisplay },
) => {
  const { display } = options
  switch (display._tag) {
    case 'Loading':
      return [PanelParts.header(h, { title: 'Pull request' }), LoadingPullRequest(h)]
    case 'NoPullRequest':
      return [
        PanelParts.header(h, { title: 'Pull request' }),
        PanelParts.empty(h, {
          icon: panelIcons.search,
          title: 'No pull request named',
          text: 'Open a pull request from the Pull requests panel.',
          marker: 'data-pr-no-pull-request',
        }),
      ]
    case 'SignInRequired':
      return [PlainHeader(h, options.refreshing), ForgeSignInState(h, { forges: [display.forge], onRetry: PullRequestDetailPanelMessage.ClickedRetry() })]
    case 'NotFound':
      return [
        PlainHeader(h, options.refreshing),
        PanelParts.empty(h, {
          icon: panelIcons.xCircle,
          title: 'Pull request not found',
          text: display.message,
          action: { label: 'Retry', onPress: PullRequestDetailPanelMessage.ClickedRetry() },
          marker: 'data-pr-not-found',
        }),
      ]
    case 'Failed':
      return [
        PlainHeader(h, options.refreshing),
        PanelParts.error(h, {
          message: display.message,
          recovery: 'Check that NOTREcode is reachable and the forge answers, then retry.',
          action: { label: 'Retry', onPress: PullRequestDetailPanelMessage.ClickedRetry() },
        }),
      ]
    case 'Found':
      return FoundPullRequestContent(h, { ...options, found: display.found, refetchFailure: display.refetchFailure })
  }
}
