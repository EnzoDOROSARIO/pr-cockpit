import { Schema } from 'effect'
import { PullRequestReviewWrite, reviewAnchorKey } from '../../domain/pull-request-review.ts'
import { FieldText, KeptComment, reviewFieldKey } from './pull-request-review-message.ts'
import type { ReviewDrafts, ReviewDraftsChange } from './pull-request-review-message.ts'
import { writeTaskKey } from './review-task-keys.ts'

/** Drafts are shared by every panel on a pull request, so what one of them did is applied draft by draft, never as a whole set. */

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

/** What outlives the panel. An edit starts from the comment as the forge has it, so a kept one could bring an older text back over a newer. */
export const draftsWorthKeeping = (drafts: ReviewDrafts): ReviewDrafts => ({
  ...drafts,
  texts: drafts.texts.filter(({ field, text }) => field._tag !== 'Edit' && text.trim() !== ''),
})

const changedKeys = (change: ReviewDraftsChange) => {
  const before = entriesOf(change.before)
  const after = entriesOf(change.after)
  const keys = [...new Set([...before.keys(), ...after.keys()])].filter(key => !isSame(before.get(key), after.get(key)))
  return { before, after, keys }
}

export const changesNothing = (change: ReviewDraftsChange): boolean => changedKeys(change).keys.length === 0

/** The stored set with `change` in it: what `change` does not name stays, and nothing written since is removed. */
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

/** A panel's drafts once another one made `change`: what this one wrote differently stays as it is. */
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
