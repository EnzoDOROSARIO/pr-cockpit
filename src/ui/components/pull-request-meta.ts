import type { Html } from '@effect/ui/html'
import { panelClasses } from '@notrecode/web-plugin/panel'
import type { PullRequestAuthor, PullRequestChangeSize, PullRequestLabel } from '../../../plugin/domain/pull-request.ts'
import { css } from '../design/css.ts'

/**
 * The small facts a pull request carries, drawn the same wherever it shows: who opened it, its labels and how big the
 * change is. View functions over the domain Schemas, reused by the PR list rows and the detail and thread panels.
 */

const styles = {
  author: css.class({ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0 }),
  /** A person: the login's initial in a 16 px mark, as the page draws an identity (a mark, no hue). */
  mark: css.class({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 'none',
    width: '16px',
    height: '16px',
    borderRadius: 'sm',
    backgroundColor: 'bg-muted',
    color: 'fg-muted',
    fontSize: '3xs',
    fontWeight: 'medium',
    lineHeight: 'none',
    textTransform: 'uppercase',
  }),
  login: css.class({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
  ghost: css.class({ fontStyle: 'italic' }),
  labels: css.class({ display: 'inline-flex', flexWrap: 'wrap', gap: 0.5, minWidth: 0 }),
  /** The label's own colour, as a dot inside a neutral chip: the chip stays legible in both themes. */
  labelDot: css.class({ flex: 'none', width: '8px', height: '8px', borderRadius: 'full' }),
  size: css.class({ display: 'inline-flex', gap: 0.5, flex: 'none', fontFamily: 'mono', fontSize: 'xs', fontVariantNumeric: 'tabular-nums' }),
  additions: css.class({ color: 'success-ink' }),
  deletions: css.class({ color: 'danger-ink' }),
}

/** Who opened a pull request: the initial mark and the login; an account that no longer exists reads as such. */
export const AuthorMark = <M>(h: Html.H<M>, author: PullRequestAuthor | null) =>
  author === null
    ? h.span.class(`${styles.author} ${styles.ghost}`).attr('data-pull-request-author', '').children('Deleted account')
    : h.span
        .class(styles.author)
        .attr('data-pull-request-author', author.login)
        .children(h.span.class(styles.mark).attr('aria-hidden', 'true').children(author.login.slice(0, 1)), h.span.class(styles.login).children(author.login))

/** A label colour the forge reports: six hex digits, nothing else, so it is safe in a style. */
const LABEL_COLOR = /^[0-9a-f]{6}$/iu

/** How many labels a row shows before it folds the rest into `+2`. */
export const LABEL_CHIPS_SHOWN = 3

/** A label as a chip: its name, after a dot of its own colour when the forge reports a valid one. */
const LabelChip = <M>(h: Html.H<M>, label: PullRequestLabel) =>
  h.span
    .class(panelClasses.chip)
    .attr('data-pull-request-label', label.name)
    .children(
      LABEL_COLOR.test(label.color) &&
        h.span
          .class(styles.labelDot)
          .attr('aria-hidden', 'true')
          .style({ backgroundColor: `#${label.color}` }),
      label.name,
    )

/**
 * A pull request's labels as chips: the first `shown` (three by default), then one `+N` chip naming the rest in its
 * tooltip and its accessible name. Nothing at all with no label.
 */
export const LabelChips = <M>(h: Html.H<M>, labels: ReadonlyArray<PullRequestLabel>, shown: number = LABEL_CHIPS_SHOWN) => {
  if (labels.length === 0) {
    return false
  }
  const rest = labels.slice(shown)
  const restNames = rest.map(label => label.name).join(', ')
  return h.span
    .class(styles.labels)
    .attr('data-pull-request-labels', '')
    .children(
      labels.slice(0, shown).map(label => LabelChip(h, label).key(label.name)),
      rest.length > 0 &&
        h.span
          .class(panelClasses.chip)
          .attr('role', 'img')
          .attr('aria-label', `${rest.length} more ${rest.length === 1 ? 'label' : 'labels'}: ${restNames}`)
          .attr('data-tip', restNames)
          .children(`+${rest.length}`),
    )
}

/** How big the change is: `+12 −3`, read as "12 additions, 3 deletions"; nothing when the forge did not report it. */
export const ChangeSize = <M>(h: Html.H<M>, size: PullRequestChangeSize | null) =>
  size !== null &&
  h.span
    .class(styles.size)
    .attr('role', 'img')
    .attr(
      'aria-label',
      `${size.additions} ${size.additions === 1 ? 'addition' : 'additions'}, ${size.deletions} ${size.deletions === 1 ? 'deletion' : 'deletions'}`,
    )
    .attr('data-tip', `${size.changedFiles} ${size.changedFiles === 1 ? 'file' : 'files'} changed`)
    .children(h.span.class(styles.additions).children(`+${size.additions}`), h.span.class(styles.deletions).children(`−${size.deletions}`))
