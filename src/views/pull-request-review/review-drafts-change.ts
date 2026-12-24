import { Schema } from 'effect'
import { PullRequestReviewWrite, reviewAnchorKey } from '../../domain/pull-request-review.ts'
import { FieldText, KeptComment, reviewFieldKey } from './pull-request-review-message.ts'
import type { ReviewDrafts, ReviewDraftsChange } from './pull-request-review-message.ts'
import { writeTaskKey } from './review-task-keys.ts'

export const noReviewDrafts: ReviewDrafts = { comments: [], texts: [], unanswered: [] }

const DraftEntry = Schema.TaggedUnion({ Comment: { comment: KeptComment }, Text: { text: FieldText }, Unanswered: { write: PullRequestReviewWrite } })
type DraftEntry = typeof DraftEntry.Type

const sameEntry = Schema.toEquivalence(DraftEntry)

const isSame = (left: DraftEntry | undefined, right: DraftEntry | undefined): boolean =>
  left === undefined || right === undefined ? left === right : sameEntry(left, right)

type DraftEntries = ReadonlyMap<string, DraftEntry>

const entriesOf = (drafts: ReviewDrafts): DraftEntries =>
  new Map<string, DraftEntry>([
    ...drafts.comments.map((comment): [string, DraftEntry] => [`comment:${reviewAnchorKey(comment.anchor)}`, { _tag: 'Comment', comment }]),
    ...drafts.texts.map((text): [string, DraftEntry] => [`text:${reviewFieldKey(text.field)}`, { _tag: 'Text', text }]),
    ...drafts.unanswered.map((write): [string, DraftEntry] => [`unanswered:${writeTaskKey(write)}`, { _tag: 'Unanswered', write }]),
  ])

const draftsOf = (entries: DraftEntries): ReviewDrafts => {
  const all = [...entries.values()]
  return {
    comments: all.flatMap(entry => (entry._tag === 'Comment' ? [entry.comment] : [])),
    texts: all.flatMap(entry => (entry._tag === 'Text' ? [entry.text] : [])),
    unanswered: all.flatMap(entry => (entry._tag === 'Unanswered' ? [entry.write] : [])),
  }
}

const isTextWorthKeeping = ({ field, text }: ReviewDrafts['texts'][number]): boolean => field._tag !== 'Edit' && text.trim() !== ''

export const draftsWorthKeeping = (drafts: ReviewDrafts): ReviewDrafts => ({ ...drafts, texts: drafts.texts.filter(isTextWorthKeeping) })

const changedKeys = (change: ReviewDraftsChange) => {
  const before = entriesOf(change.before)
  const after = entriesOf(change.after)
  const keys = [...new Set([...before.keys(), ...after.keys()])].filter(key => !isSame(before.get(key), after.get(key)))
  return { before, after, keys }
}

export const changesNothing = (change: ReviewDraftsChange): boolean => changedKeys(change).keys.length === 0

export const storedDraftsAfter = (stored: ReviewDrafts, change: ReviewDraftsChange): ReviewDrafts => {
  const { before, after, keys } = changedKeys(change)
  const entries = new Map(entriesOf(stored))
  for (const key of keys) {
    const now = after.get(key)
    if (now !== undefined) {
      entries.set(key, now)
    } else if (isSame(entries.get(key), before.get(key))) {
      entries.delete(key)
    }
  }
  return draftsOf(entries)
}

export const shownDraftsAfter = (shown: ReviewDrafts, change: ReviewDraftsChange): ReviewDrafts => {
  const { before, after, keys } = changedKeys(change)
  const entries = new Map(entriesOf(shown))
  const comparable = entriesOf(draftsWorthKeeping(shown))
  for (const key of keys) {
    const now = after.get(key)
    if (isSame(comparable.get(key), before.get(key))) {
      if (now === undefined) {
        entries.delete(key)
      } else {
        entries.set(key, now)
      }
    }
  }
  return draftsOf(entries)
}
