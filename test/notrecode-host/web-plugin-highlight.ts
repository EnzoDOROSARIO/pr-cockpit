/**
 * Test stand-in for `@notrecode/web-plugin/highlight` (NOTREcode `packages/web-plugin/src/highlight.ts` at 620c06c42).
 * `languageOf`, `splitPieces` and the limits are copied as the host writes them. `lines` does not load shiki: it keeps
 * the host's contract (null for a language it has no grammar for and for code over the limits, one token list per line
 * that spells the line) with a small tokenizer of its own, so a test sees coloured tokens without a grammar. Each tone's
 * class stands for a class of its own (`tone-<tone>`).
 */
import { Effect } from 'effect'

export const highlightLimits = { bytes: 200_000, lines: 5000 } as const

const grammars = new Set([
  'typescript',
  'tsx',
  'json',
  'jsonc',
  'css',
  'scss',
  'markdown',
  'yaml',
  'toml',
  'ini',
  'shellscript',
  'nix',
  'rust',
  'go',
  'python',
  'sql',
  'make',
  'diff',
  'docker',
])

const aliases = new Map(
  Object.entries({
    ts: 'typescript',
    mts: 'typescript',
    cts: 'typescript',
    typescript: 'typescript',
    js: 'typescript',
    mjs: 'typescript',
    cjs: 'typescript',
    javascript: 'typescript',
    tsx: 'tsx',
    jsx: 'tsx',
    json: 'json',
    jsonc: 'jsonc',
    json5: 'jsonc',
    css: 'css',
    scss: 'scss',
    md: 'markdown',
    markdown: 'markdown',
    yml: 'yaml',
    yaml: 'yaml',
    toml: 'toml',
    ini: 'ini',
    sh: 'shellscript',
    bash: 'shellscript',
    zsh: 'shellscript',
    shell: 'shellscript',
    shellscript: 'shellscript',
    console: 'shellscript',
    nix: 'nix',
    rs: 'rust',
    rust: 'rust',
    go: 'go',
    py: 'python',
    python: 'python',
    sql: 'sql',
    make: 'make',
    makefile: 'make',
    mk: 'make',
    diff: 'diff',
    patch: 'diff',
    docker: 'docker',
    dockerfile: 'docker',
  }),
)

const languageOf = (hint: string): string | undefined => {
  const name = (hint.split('/').at(-1) ?? '').toLowerCase()
  if (name === '') {
    return undefined
  }
  const dot = name.lastIndexOf('.')
  return aliases.get(name) ?? (dot > 0 ? aliases.get(name.slice(dot + 1)) : undefined)
}

const Tones = ['keyword', 'string', 'comment', 'constant', 'function', 'parameter', 'punctuation', 'link'] as const
export type Tone = (typeof Tones)[number]

export interface Token {
  readonly text: string
  readonly tone: Tone | null
}

const toneClasses = {
  keyword: 'tone-keyword',
  string: 'tone-string',
  comment: 'tone-comment',
  constant: 'tone-constant',
  function: 'tone-function',
  parameter: 'tone-parameter',
  punctuation: 'tone-punctuation',
  link: 'tone-link',
} satisfies Readonly<Record<Tone, string>>

/** The stand-in's own tokenizer: a few keywords, quoted strings, numbers and booleans, line comments; the rest plain. */
const TOKEN =
  /(?<comment>\/\/.*$)|(?<string>'[^']*'|"[^"]*")|(?<keyword>\b(?:const|let|var|import|export|from|return|function|if|else)\b)|(?<constant>\b(?:true|false|null|\d+)\b)/gu

const tokensOfLine = (line: string): ReadonlyArray<Token> => {
  const tokens: Array<Token> = []
  let offset = 0
  for (const match of line.matchAll(TOKEN)) {
    const tone = Tones.find(each => match.groups?.[each] !== undefined) ?? null
    if (match.index > offset) {
      tokens.push({ text: line.slice(offset, match.index), tone: null })
    }
    tokens.push({ text: match[0], tone })
    offset = match.index + match[0].length
  }
  if (offset < line.length || tokens.length === 0) {
    tokens.push({ text: line.slice(offset), tone: null })
  }
  return tokens
}

const lines = (input: { readonly code: string; readonly language: string }): Effect.Effect<ReadonlyArray<ReadonlyArray<Token>> | null> =>
  Effect.sync(() => {
    const language = languageOf(input.language)
    if (language === undefined || !grammars.has(language) || input.code.length > highlightLimits.bytes) {
      return null
    }
    const split = input.code.split('\n')
    return split.length > highlightLimits.lines ? null : split.map(tokensOfLine)
  })

interface Piece<T> {
  readonly text: string
  readonly tone: T | null
  readonly match: number | null
}

const splitPieces = <T>(input: {
  readonly tokens: ReadonlyArray<{ readonly text: string; readonly tone: T | null }>
  readonly ranges: ReadonlyArray<{ readonly start: number; readonly end: number; readonly index: number }>
}): ReadonlyArray<Piece<T>> => {
  if (input.ranges.length === 0) {
    return input.tokens.map(token => ({ text: token.text, tone: token.tone, match: null }))
  }
  const cuts = [...new Set(input.ranges.flatMap(range => [range.start, range.end]))]
  const pieces: Array<Piece<T>> = []
  let offset = 0
  for (const token of input.tokens) {
    const end = offset + token.text.length
    const inside = cuts.filter(cut => cut > offset && cut < end)
    const edges = [offset, ...inside, end]
    for (const [at, from] of edges.slice(0, -1).entries()) {
      const to = edges[at + 1] ?? end
      const range = input.ranges.find(each => from >= each.start && to <= each.end)
      pieces.push({ text: token.text.slice(from - offset, to - offset), tone: token.tone, match: range?.index ?? null })
    }
    offset = end
  }
  return pieces
}

export class Highlight {
  static readonly tones = Tones
  static readonly languageOf = languageOf
  static readonly lines = lines
  static readonly toneClasses = toneClasses
  static readonly splitPieces = splitPieces
}
