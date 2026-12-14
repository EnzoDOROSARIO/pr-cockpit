import { Component, Mount } from '@effect/ui'
import { Effect, Schema } from 'effect'

/**
 * Keeps the focus where it was across the remount `IslandEvents.ParamsChanged` causes: the layout mounts the panel's
 * body again on its new params, so the control the person just used (a filter, the search box) is a new element and the
 * old one, with the focus, is gone.
 *
 * The panel remembers which control it was before it sends the params (`rememberFocusAfterRemount`, from a Command), and
 * the new body's toolbar takes it once it is drawn (`RestoreFocusAfterRemount`, a mount) and focuses the same control.
 * The note lives in this module, outside both instances, because nothing else outlives the remount; there is one slot
 * since the panel kind is single-instance (`multiple: false`), and reading it empties it, so a later mount never takes a
 * stale one.
 */

/** The panel's controls the focus can be handed over to, as each one's `data-pr-focus` names it. */
export const PanelFocusTarget = Schema.Literals(['search', 'state', 'involvement', 'project', 'draft', 'review', 'checks', 'sort'])
export type PanelFocusTarget = typeof PanelFocusTarget.Type

let focusAfterRemount: PanelFocusTarget | null = null

/** Notes the control to focus once the panel's body mounts again. */
export const rememberFocusAfterRemount = (target: PanelFocusTarget): void => {
  focusAfterRemount = target
}

/** The control noted for this mount, if any, emptying the note. */
const takeFocusAfterRemount = (): PanelFocusTarget | null => {
  const target = focusAfterRemount
  focusAfterRemount = null
  return target
}

/**
 * Focuses the control: the search box with its caret at the end, or a filter's picked segment, else its first button
 * (a select's trigger). `false` while the control is not drawn yet.
 */
const focusControl = (toolbar: HTMLElement, target: PanelFocusTarget): boolean => {
  const field = toolbar.querySelector<HTMLInputElement>(`input[data-pr-focus="${target}"]`)
  if (field !== null) {
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
    return true
  }
  const control =
    toolbar.querySelector<HTMLElement>(`[data-pr-focus="${target}"] [aria-pressed="true"]`) ??
    toolbar.querySelector<HTMLElement>(`[data-pr-focus="${target}"] button`)
  control?.focus()
  return control !== null
}

/**
 * The toolbar's mount: focuses the control the previous body noted, now, or on the next frame when a child component
 * (a select) draws its trigger after the toolbar commits. Nothing noted, nothing happens.
 */
export const RestoreFocusAfterRemount = Mount.make('RestoreFocusAfterRemount', { args: {} }, (toolbar: HTMLElement) =>
  Effect.sync(() => {
    const target = takeFocusAfterRemount()
    if (target !== null && !focusControl(toolbar, target)) {
      toolbar.ownerDocument.defaultView?.requestAnimationFrame(() => focusControl(toolbar, target))
    }
    return Component.noop
  }),
)
