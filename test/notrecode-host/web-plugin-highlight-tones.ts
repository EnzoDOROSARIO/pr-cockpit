/**
 * Test stand-in for `@notrecode/web-plugin/highlight-tones` (NOTREcode `packages/web-plugin/src/highlight-tones.ts` at
 * 934f0d621): each tone's class stands for a class of its own (`tone-<tone>`).
 */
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
