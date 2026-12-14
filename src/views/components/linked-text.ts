import type { Html } from '@effect/ui/html'

/**
 * Text a forge hands over (a pull request description) drawn as plain text with its web addresses made links. Nothing
 * in it is ever read as markup: the page lends islands no Markdown renderer, and forge-provided HTML is never injected,
 * so `<b>` stays the four characters a person typed. Only `http:` and `https:` addresses become links, opened in a new
 * tab with no referrer.
 */

/** A run of text, or one web address in it. */
export type LinkedTextSegment = { readonly _tag: 'Text'; readonly text: string } | { readonly _tag: 'Link'; readonly url: string }

/** An `http:` or `https:` address: up to a space, a quote, an angle bracket or a bracket. */
const WEB_ADDRESS = /https?:\/\/[^\s<>"'()[\]]+/gu

/** Punctuation that ends a sentence after an address rather than belonging to it. */
const TRAILING_PUNCTUATION = /[.,;:!?]+$/u

/** Splits text into its runs of text and its web addresses, in order; the address keeps no sentence punctuation after it. */
export const splitTextIntoLinks = (text: string): ReadonlyArray<LinkedTextSegment> => {
  const segments: Array<LinkedTextSegment> = []
  let rest = 0
  for (const match of text.matchAll(WEB_ADDRESS)) {
    const url = match[0].replace(TRAILING_PUNCTUATION, '')
    if (match.index > rest) {
      segments.push({ _tag: 'Text', text: text.slice(rest, match.index) })
    }
    segments.push({ _tag: 'Link', url })
    rest = match.index + url.length
  }
  if (rest < text.length) {
    segments.push({ _tag: 'Text', text: text.slice(rest) })
  }
  return segments
}

/** Text with its web addresses as links, each opened in a new tab; the caller's element keeps the text's line breaks. */
export const LinkedText = <M>(h: Html.H<M>, text: string) =>
  splitTextIntoLinks(text).map(segment =>
    segment._tag === 'Text' ? segment.text : h.a.attr('href', segment.url).attr('target', '_blank').attr('rel', 'noreferrer').children(segment.url),
  )
