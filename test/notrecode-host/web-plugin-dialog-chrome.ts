/**
 * Test stand-in for `@notrecode/web-plugin/dialog-chrome` (NOTREcode `packages/web-plugin/src/dialog-chrome.ts` at
 * f71c533d0): the frame every dialog a view draws itself shares. The classes are names of their own (a test never reads
 * a style); `closeButton` is copied as the host draws it, a ghost icon button named `Close` unless told otherwise. Its
 * types come from types/notrecode-host.d.ts.
 */
import type { Html } from '@effect/ui/html'

/** One frame for every dialog: the layer, its backdrop, the card, the title row and the footer of actions. */
export const dialogClasses = {
  layer: 'dialog-layer',
  backdrop: 'dialog-backdrop',
  sheet: 'dialog-sheet',
  head: 'dialog-head',
  title: 'dialog-title',
  actions: 'dialog-actions',
  close: 'dialog-close',
} as const

/** The ghost icon button that closes a dialog; its accessible name is `label`. */
export const closeButton = <M>(h: Html.H<M>, input: { readonly onPress: M; readonly label?: string }) =>
  h.button
    .attr('type', 'button')
    .attr('aria-label', input.label ?? 'Close')
    .class(dialogClasses.close)
    .on('click', input.onPress)
    .children(h.span.class('icon-close').attr('aria-hidden', 'true'))
