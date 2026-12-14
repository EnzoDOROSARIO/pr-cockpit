import { Effect, Schema } from 'effect'

/**
 * Putting text a view shows onto the clipboard, as the page itself does (NOTREcode's `copyText`, which the page does not
 * lend islands): `navigator.clipboard` where the page is a secure context (https, localhost), else the older selection
 * copy that a page served over plain HTTP to a phone still has.
 */

/** Neither the clipboard nor the older selection copy worked: the person has to select the text and copy it by hand. */
export class ClipboardUnavailable extends Schema.TaggedError<ClipboardUnavailable, { readonly brand: unique symbol }>()('ClipboardUnavailable', {
  message: Schema.String,
}) {}

/** The selection copy: a hidden text area holding the text, selected and copied. `false` when the browser refuses. */
const copyThroughSelection = (text: string): boolean => {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  // The only copy a page without a secure context has: deprecated, still supported by every browser.
  const copied = document.execCommand('copy')
  area.remove()
  return copied
}

const selectionCopy = (text: string) =>
  Effect.flatMap(
    Effect.sync(() => copyThroughSelection(text)),
    copied => (copied ? Effect.void : Effect.fail(new ClipboardUnavailable({ message: 'Clipboard unavailable here: select the link and copy it by hand.' }))),
  )

/** Copies `text` to the clipboard, falling back to the selection copy when the clipboard is missing or refuses. */
export const copyTextToClipboard = (text: string): Effect.Effect<void, ClipboardUnavailable> =>
  Effect.suspend(() => {
    // `navigator.clipboard` is missing outside a secure context, though the DOM types say it is always there.
    if (!('clipboard' in navigator)) {
      return selectionCopy(text)
    }
    const { clipboard } = navigator
    return Effect.tryPromise({ try: () => clipboard.writeText(text), catch: () => 'refused' as const }).pipe(Effect.catch(() => selectionCopy(text)))
  })
