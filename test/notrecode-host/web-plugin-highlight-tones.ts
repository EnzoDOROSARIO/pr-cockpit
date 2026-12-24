import type { Tone } from './web-plugin-highlight.ts'

export const toneClasses = {
  keyword: 'tone-keyword',
  string: 'tone-string',
  comment: 'tone-comment',
  constant: 'tone-constant',
  function: 'tone-function',
  parameter: 'tone-parameter',
  punctuation: 'tone-punctuation',
  link: 'tone-link',
} satisfies Readonly<Record<Tone, string>>
