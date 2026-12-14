import type { Html } from '@effect/ui/html'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { panelClasses, PanelParts } from '@notrecode/web-plugin/panel'
import type { ForgeSignIn } from '../../../plugin/domain/forge-sign-in.ts'
import { css } from '../design/css.ts'

/**
 * The sign-in state every PR Cockpit panel shows when a forge needs the viewer to sign in (or to install its CLI): what
 * to run for each forge, as the server's hint says it (`gh auth login …`), and Retry.
 */

const styles = {
  signIn: css.class({ display: 'flex', flexDirection: 'column', gap: 1, alignItems: 'center' }),
}

/** What the sign-in state shows: the forges that need a sign-in, and the message Retry sends. */
export interface ForgeSignInStateOptions<M> {
  readonly forges: ReadonlyArray<ForgeSignIn>
  readonly onRetry: M
}

/** The sign-in state (`[data-pr-sign-in]`): "Sign in to GitHub", each forge's message and command, and Retry. */
export const ForgeSignInState = <M>(h: Html.H<M>, options: ForgeSignInStateOptions<M>) =>
  h.div
    .class(panelClasses.empty)
    .attr('data-pr-sign-in', '')
    .children(
      h.span.attr('aria-hidden', 'true').class(panelClasses.emptyIcon).children(h.span.class(iconMasks.pullRequest)),
      h.h2
        .class(panelClasses.emptyTitle)
        .children(options.forges.length === 1 && options.forges[0] !== undefined ? `Sign in to ${options.forges[0].forgeName}` : 'Sign in to your forges'),
      options.forges.map(forge =>
        h.div
          .key(forge.host)
          .class(styles.signIn)
          .children(
            h.p.class(panelClasses.emptyText).children(forge.message),
            h.p.class(panelClasses.emptyText).children(PanelParts.inlineCode(h, forge.hint)),
          ),
      ),
      h.button.attr('type', 'button').class(buttonClasses.secondarySm).on('click', options.onRetry).children('Retry'),
    )
