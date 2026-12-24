import { Schema } from 'effect'
import { AUTHOR_FILTER_ME, authorFilterOf, authorOfFilter, sameAuthorFilter } from './pull-request-filters.ts'
import type { AuthorFilter, LabelFilter } from './pull-request-filters.ts'
import { PullRequestAuthor, PullRequestLabel } from './pull-request.ts'
import type { PullRequestListEntry } from './pull-request.ts'

/** The filters whose choices a forge knows beyond the pull requests already read. */
export const PullRequestFilterOptionKind = Schema.Literals(['authors', 'labels'])
export type PullRequestFilterOptionKind = typeof PullRequestFilterOptionKind.Type

export const PullRequestFilterOptions = Schema.Struct({
  authors: Schema.Array(PullRequestAuthor),
  labels: Schema.Array(PullRequestLabel),
  /** More match than are listed: narrow the search. */
  truncated: Schema.Boolean,
})
export type PullRequestFilterOptions = typeof PullRequestFilterOptions.Type

export const authorOptionKey = (author: PullRequestAuthor): string => authorFilterOf(author).toLowerCase()

export const labelOptionKey = (label: PullRequestLabel): string => label.name.toLowerCase()

/** The first of the options that share a key, in the order of their keys. */
const distinctByKey = <Option>(options: ReadonlyArray<Option>, keyOf: (option: Option) => string): ReadonlyArray<Option> => {
  const byKey = new Map<string, Option>()
  for (const option of options) {
    if (!byKey.has(keyOf(option))) {
      byKey.set(keyOf(option), option)
    }
  }
  return [...byKey].toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([, option]) => option)
}

/** Several repositories often share people and labels: one option for each, by name, at most `limit` of a kind. */
export const mergePullRequestFilterOptions = (reads: ReadonlyArray<PullRequestFilterOptions>, limit: number): PullRequestFilterOptions => {
  const authors = distinctByKey(
    reads.flatMap(read => read.authors),
    authorOptionKey,
  )
  const labels = distinctByKey(
    reads.flatMap(read => read.labels),
    labelOptionKey,
  )
  return {
    authors: authors.slice(0, limit),
    labels: labels.slice(0, limit),
    truncated: reads.some(read => read.truncated) || authors.length > limit || labels.length > limit,
  }
}

/** An option as a picker lists it, with how many of the pull requests already read have it. */
export interface PullRequestFilterChoice<Option> {
  readonly key: string
  readonly option: Option
  readonly loadedCount: number
}

interface ChoiceSources<Option> {
  /** The options of every loaded pull request, one for each time it occurs. */
  readonly loaded: ReadonlyArray<Option>
  readonly offered: ReadonlyArray<Option>
  /** What `offered` answers: options found for another search are only shown while they match this one. */
  readonly offeredFor: string | null
  readonly search: string
  /** Listed first whatever the search. */
  readonly applied: ReadonlyArray<Option>
  /** Kept in their place, or listed first when the search leaves them out. */
  readonly ticked: ReadonlyArray<Option>
}

const choicesOf = <Option>(
  sources: ChoiceSources<Option>,
  keyOf: (option: Option) => string,
  textOf: (option: Option) => string,
): ReadonlyArray<PullRequestFilterChoice<Option>> => {
  const sought = sources.search.trim().toLowerCase()
  const matchesSearch = (option: Option) => textOf(option).toLowerCase().includes(sought)
  const loadedByKey = new Map<string, PullRequestFilterChoice<Option>>()
  for (const option of sources.loaded) {
    const key = keyOf(option)
    const known = loadedByKey.get(key)
    loadedByKey.set(key, { key, option: known?.option ?? option, loadedCount: (known?.loadedCount ?? 0) + 1 })
  }
  const loaded = [...loadedByKey.values()]
    .filter(choice => matchesSearch(choice.option))
    .toSorted((left, right) => right.loadedCount - left.loadedCount || (left.key < right.key ? -1 : 1))
  const offeredByKey = new Map(sources.offered.map(option => [keyOf(option), option]))
  const offered = distinctByKey(sources.offered, keyOf)
    .filter(option => !loadedByKey.has(keyOf(option)) && (sources.offeredFor === sought || matchesSearch(option)))
    .map(option => ({ key: keyOf(option), option, loadedCount: 0 }))
  const found = [...loaded, ...offered]
  const known = (option: Option): PullRequestFilterChoice<Option> => {
    const key = keyOf(option)
    return loadedByKey.get(key) ?? { key, option: offeredByKey.get(key) ?? option, loadedCount: 0 }
  }
  const applied = sources.applied.map(known)
  const appliedKeys = new Set(applied.map(choice => choice.key))
  const rest = found.filter(choice => !appliedKeys.has(choice.key))
  const restKeys = new Set(rest.map(choice => choice.key))
  const leftOut = sources.ticked.map(known).filter(choice => !appliedKeys.has(choice.key) && !restKeys.has(choice.key))
  return [...applied, ...leftOut, ...rest]
}

export interface PullRequestFilterChoicesRequest {
  readonly loaded: ReadonlyArray<PullRequestListEntry>
  readonly offered: PullRequestFilterOptions | null
  readonly offeredFor: string | null
  readonly search: string
}

/** The picked author, then the authors of the loaded pull requests, most pull requests first, then those the forge offers. */
export const authorChoicesOf = (
  request: PullRequestFilterChoicesRequest & { readonly picked: AuthorFilter },
): ReadonlyArray<PullRequestFilterChoice<PullRequestAuthor>> =>
  choicesOf(
    {
      ...request,
      loaded: request.loaded.flatMap(entry => (entry.author === null ? [] : [entry.author])),
      offered: request.offered?.authors ?? [],
      applied: request.picked === '' || sameAuthorFilter(request.picked, AUTHOR_FILTER_ME) ? [] : [authorOfFilter(request.picked)],
      ticked: [],
    },
    authorOptionKey,
    author => author.login,
  )

const unknownLabel = (name: string): PullRequestLabel => ({ name, color: '' })

/** The labels that already filter, then those of the loaded pull requests, most pull requests first, then those the forge offers. */
export const labelChoicesOf = (
  request: PullRequestFilterChoicesRequest & { readonly applied: LabelFilter; readonly ticked: LabelFilter },
): ReadonlyArray<PullRequestFilterChoice<PullRequestLabel>> =>
  choicesOf(
    {
      ...request,
      loaded: request.loaded.flatMap(entry => entry.labels),
      offered: request.offered?.labels ?? [],
      applied: request.applied.map(unknownLabel),
      ticked: request.ticked.map(unknownLabel),
    },
    labelOptionKey,
    label => label.name,
  )
