import type { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { css } from '../design/css.ts'

const styles = {
  refreshIcon: css.class({ marginInlineEnd: 0.5 }),
}

/** A panel header's Refresh button (`[data-pr-refresh]`): `Refreshing…` and busy while the panel's own refresh runs. */
export const RefreshButton = <M>(h: Html.H<M>, options: { readonly refreshing: boolean; readonly onPress: M }) =>
  h.button
    .attr('type', 'button')
    .class(buttonClasses.secondarySm)
    .attr('aria-busy', String(options.refreshing))
    .attr('data-pr-refresh', '')
    .on('click', options.onPress)
    .children(h.span.class(`${iconMasks.refresh} ${styles.refreshIcon}`).attr('aria-hidden', 'true'), options.refreshing ? 'Refreshing…' : 'Refresh')
