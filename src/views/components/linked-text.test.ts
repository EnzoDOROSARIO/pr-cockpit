import { describe, expect, it } from '@effect/vitest'
import { splitTextIntoLinks } from './linked-text.ts'

describe('splitTextIntoLinks', () => {
  it('finds every http and https address in text, keeping the text around them as it was', () => {
    expect(splitTextIntoLinks('See https://example.com/a?b=1#c and http://ci.example/run/2\nThanks')).toEqual([
      { _tag: 'Text', text: 'See ' },
      { _tag: 'Link', url: 'https://example.com/a?b=1#c' },
      { _tag: 'Text', text: ' and ' },
      { _tag: 'Link', url: 'http://ci.example/run/2' },
      { _tag: 'Text', text: '\nThanks' },
    ])
  })

  it('leaves the punctuation that ends a sentence, and the brackets of Markdown, out of the address', () => {
    expect(splitTextIntoLinks('Fixed in https://example.com/pr/1. See [the run](https://ci.example/2), (https://example.com/x)!')).toEqual([
      { _tag: 'Text', text: 'Fixed in ' },
      { _tag: 'Link', url: 'https://example.com/pr/1' },
      { _tag: 'Text', text: '. See [the run](' },
      { _tag: 'Link', url: 'https://ci.example/2' },
      { _tag: 'Text', text: '), (' },
      { _tag: 'Link', url: 'https://example.com/x' },
      { _tag: 'Text', text: ')!' },
    ])
  })

  it('makes nothing else a link: no other scheme, no markup, no bare domain', () => {
    expect(splitTextIntoLinks('javascript:alert(1) <a href="x">y</a> example.com')).toEqual([
      { _tag: 'Text', text: 'javascript:alert(1) <a href="x">y</a> example.com' },
    ])
    expect(splitTextIntoLinks('')).toEqual([])
  })
})
