import type { Html } from '@effect/ui/html'

export type LinkedTextSegment = { readonly _tag: 'Text'; readonly text: string } | { readonly _tag: 'Link'; readonly url: string }

const WEB_ADDRESS = /https?:\/\/[^\s<>"'()[\]]+/gu

const TRAILING_PUNCTUATION = /[.,;:!?]+$/u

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

export const LinkedText = <M>(h: Html.H<M>, text: string) =>
  splitTextIntoLinks(text).map(segment =>
    segment._tag === 'Text' ? segment.text : h.a.attr('href', segment.url).attr('target', '_blank').attr('rel', 'noreferrer').children(segment.url),
  )
