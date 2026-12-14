import type { Html } from '@effect/ui/html'
import { repositorySlug } from '../../../plugin/domain/forge-repository.ts'
import { pullRequestTargetKey, pullRequestTargetOf } from '../../../plugin/domain/pull-request-target.ts'
import type { PullRequestListEntry } from '../../../plugin/domain/pull-request.ts'
import { css } from '../design/css.ts'
import { AuthorMark, ChangeSize, LabelChips } from './pull-request-meta.ts'
import { ChecksStateIcon, PullRequestStateIcon, ReviewDecisionIcon } from './pull-request-status-icons.ts'
import { RelativeTime } from './relative-time.ts'

/**
 * One pull request as a two-line row. Line 1: the state icon, `#number`, the title, the checks and review icons and the
 * change size. Line 2: the author, the repository, up to three labels and when it was last updated.
 *
 * The `#number title` is a real link to the pull request's page on the forge, opened in a new browser tab, and its hit
 * area covers the whole row, so a press anywhere on the row opens it, and Tab reaches each row once. The icons sit above
 * that area so their tooltips show.
 *
 * Given `onOpen`, a plain press (an unmodified primary click, or Enter on the link) sends that message instead, and the
 * browser does not follow the link: the PR list opens the Pull request panel with it. A middle click or a modifier
 * click (`ctrl`, `meta`, `shift`, `alt`) still opens the forge's page as any link does.
 */

/** A row's identity among every repository's pull requests: `host/owner/name#number`, case-folded, what keys it in a list. */
export const pullRequestRowKey = (entry: Pick<PullRequestListEntry, 'repository' | 'number'>): string => pullRequestTargetKey(pullRequestTargetOf(entry))

const styles = {
  row: css.class({
    position: 'relative',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: 0.5,
    minWidth: 0,
    paddingBlock: 1.25,
    paddingInline: 1,
    transitionProperty: 'background-color',
    transitionDuration: 'fast',
    transitionTimingFunction: 'hover',
    '& + &': { borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'border' },
    _hover: { backgroundColor: 'bg-hover' },
  }),
  line: css.class({ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }),
  /** The second line starts under the title, past the state icon. */
  meta: css.class({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 1,
    rowGap: 0.5,
    minWidth: 0,
    paddingInlineStart: 3,
    color: 'fg-muted',
    fontSize: 'xs',
  }),
  link: css.class({
    display: 'flex',
    alignItems: 'baseline',
    gap: 0.75,
    flex: '1 1 0',
    minWidth: 0,
    color: 'fg',
    textDecoration: 'none',
    outline: 'none',
    // The link's hit area is the whole row (the row is `position: relative`): a press anywhere opens it.
    _after: { content: '""', position: 'absolute', inset: 0, borderRadius: 'md' },
    '&:focus-visible::after': { outlineWidth: '2px', outlineStyle: 'solid', outlineColor: 'focus', outlineOffset: '-2px' },
  }),
  number: css.class({ flex: 'none', color: 'fg-subtle', fontFamily: 'mono', fontSize: 'xs', fontVariantNumeric: 'tabular-nums' }),
  title: css.class({ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'md', fontWeight: 'medium' }),
  /** Above the link's hit area, so a tooltip shows under the pointer. */
  raised: css.class({ position: 'relative', zIndex: 1, display: 'inline-flex', alignItems: 'center', gap: 1, flex: 'none' }),
  repository: css.class({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
  updated: css.class({ position: 'relative', zIndex: 1, marginInlineStart: 'auto', color: 'fg-subtle', fontVariantNumeric: 'tabular-nums' }),
}

/** What a row draws besides its pull request: the moment its ages are measured from, and what a plain press sends. */
export interface PullRequestRowOptions<M> {
  readonly entry: PullRequestListEntry
  /** When the list was read (epoch milliseconds): the row's relative time is aged from it. */
  readonly nowMillis: number
  /** The message a plain press on the row sends instead of following its link; without it the link is followed. */
  readonly onOpen?: M
}

/**
 * Whether a click is a plain press: the primary button with no modifier key. A middle click never reaches `click`
 * (browsers send it as `auxclick`), and a modifier click asks the browser for a new tab or window.
 */
export const isPlainPrimaryClick = (click: Pick<Html.PointerPayload, 'button' | 'ctrl' | 'meta' | 'shift' | 'alt'>): boolean =>
  click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

/** One pull request row (`li[data-pull-request]`), for a list of rows (`ul`). */
export const PullRequestRow = <M>(h: Html.H<M>, options: PullRequestRowOptions<M>) => {
  const { entry, onOpen } = options
  const link = h.a.class(styles.link).attr('href', entry.url).attr('target', '_blank').attr('rel', 'noreferrer')
  return h.li
    .class(styles.row)
    .attr('data-pull-request', pullRequestRowKey(entry))
    .children(
      h.div
        .class(styles.line)
        .children(
          h.span.class(styles.raised).children(PullRequestStateIcon(h, entry)),
          (onOpen === undefined ? link : link.on('click', click => (isPlainPrimaryClick(click) ? onOpen : undefined), { preventDefault: true })).children(
            h.span.class(styles.number).children(`#${entry.number}`),
            ' ',
            h.span.class(styles.title).children(entry.title),
          ),
          h.span
            .class(styles.raised)
            .children(ChecksStateIcon(h, entry.checksState), ReviewDecisionIcon(h, entry.reviewDecision), ChangeSize(h, entry.changeSize)),
        ),
      h.div
        .class(styles.meta)
        .children(
          AuthorMark(h, entry.author),
          h.span.class(styles.repository).attr('data-pull-request-repository', repositorySlug(entry.repository)).children(repositorySlug(entry.repository)),
          h.span.class(styles.raised).children(LabelChips(h, entry.labels)),
          h.span
            .class(styles.updated)
            .children(RelativeTime(h, { atMillis: entry.updatedAt.epochMilliseconds, nowMillis: options.nowMillis, verb: 'Updated' })),
        ),
    )
}
