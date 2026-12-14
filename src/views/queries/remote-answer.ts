import { Schema } from 'effect'

/**
 * What a panel holds of one read from the server, in its Model: nothing yet, the last answer, or why the last read
 * failed (with the answer before it), each saying whether a read is running now (`waiting`).
 *
 * The views read the server through Commands into the Model, not through `@effect/ui`'s `Query`: the NOTREcode page
 * does not lend `Query` to a prebuilt island (see `LENT` in scripts/build-ui.ts). The cases keep the names the views
 * switch on (`Initial`, `Success`, `Failure`), so a view reads a held answer the way it read a query's result.
 */

export type RemoteAnswer<A, E> =
  | { readonly _tag: 'Initial'; readonly waiting: boolean }
  | { readonly _tag: 'Success'; readonly value: A; readonly waiting: boolean }
  /** The last read failed: `previous` is the answer before it, still worth showing, or `null`. */
  | { readonly _tag: 'Failure'; readonly failure: E; readonly previous: A | null; readonly waiting: boolean }

/** The Schema of a held answer whose value is `value` and whose failure is `failure`: a Model field. */
export const RemoteAnswer = <Value extends Schema.Constraint, Failure extends Schema.Constraint>(value: Value, failure: Failure) =>
  Schema.Union([
    Schema.TaggedStruct('Initial', { waiting: Schema.Boolean }),
    Schema.TaggedStruct('Success', { value, waiting: Schema.Boolean }),
    Schema.TaggedStruct('Failure', { failure, previous: Schema.NullOr(value), waiting: Schema.Boolean }),
  ])

/** Nothing asked for yet. */
export const notAskedAnswer: RemoteAnswer<never, never> = { _tag: 'Initial', waiting: false }

/** The same answer, with a read running: what shows stays until the read ends. */
export const readingAnswer = <A, E>(answer: RemoteAnswer<A, E>): RemoteAnswer<A, E> => ({ ...answer, waiting: true })

/** A read answered `value`. */
export const answeredWith = <A>(value: A): RemoteAnswer<A, never> => ({ _tag: 'Success', value, waiting: false })

/** The latest answer held: the success, the one before a failure, or `null`. */
export const latestValueOf = <A, E>(answer: RemoteAnswer<A, E>): A | null => {
  switch (answer._tag) {
    case 'Initial':
      return null
    case 'Success':
      return answer.value
    case 'Failure':
      return answer.previous
  }
}

/** A read failed with `failure`: the answer before it is kept as `previous`. */
export const failedWith = <A, E>(answer: RemoteAnswer<A, E>, failure: E): RemoteAnswer<A, E> => ({
  _tag: 'Failure',
  failure,
  previous: latestValueOf(answer),
  waiting: false,
})
