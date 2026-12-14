import { Schema } from 'effect'

/** The NOTREcode page does not lend `@effect/ui`'s `Query` to a prebuilt island (`LENT` in scripts/lent-modules.ts). */

export type RemoteAnswer<A, E> =
  | { readonly _tag: 'Initial'; readonly waiting: boolean }
  | { readonly _tag: 'Success'; readonly value: A; readonly waiting: boolean }
  | { readonly _tag: 'Failure'; readonly failure: E; readonly previous: A | null; readonly waiting: boolean }

export const RemoteAnswer = <Value extends Schema.Constraint, Failure extends Schema.Constraint>(value: Value, failure: Failure) =>
  Schema.Union([
    Schema.TaggedStruct('Initial', { waiting: Schema.Boolean }),
    Schema.TaggedStruct('Success', { value, waiting: Schema.Boolean }),
    Schema.TaggedStruct('Failure', { failure, previous: Schema.NullOr(value), waiting: Schema.Boolean }),
  ])

export const notAskedAnswer: RemoteAnswer<never, never> = { _tag: 'Initial', waiting: false }

export const readingAnswer = <A, E>(answer: RemoteAnswer<A, E>): RemoteAnswer<A, E> => ({ ...answer, waiting: true })

export const answeredWith = <A>(value: A): RemoteAnswer<A, never> => ({ _tag: 'Success', value, waiting: false })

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

export const failedWith = <A, E>(answer: RemoteAnswer<A, E>, failure: E): RemoteAnswer<A, E> => ({
  _tag: 'Failure',
  failure,
  previous: latestValueOf(answer),
  waiting: false,
})
