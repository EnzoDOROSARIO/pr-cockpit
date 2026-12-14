import type { OperationDef } from '@notrecode/kernel/operation'
import { KernelClient } from '@notrecode/web-plugin/client'
import type { ClientError, TransportClient } from '@notrecode/web-plugin/client'
import { Effect, Layer, Schema, Stream } from 'effect'

/**
 * A `KernelClient` for the views' tests. Each operation a test answers is served by its handler, and every input,
 * output and typed error crosses as JSON through the operation's own Schemas (`Schema.toCodecJson`, as the kernel encodes
 * a call), so a contract a view encodes or decodes wrongly fails here as it would over the wire. A call to an operation
 * no handler answers fails with an `OperationDenied` naming it, as an operation the page may not reach does.
 */

/** How a call failed on the wire: the operation's own error, encoded with its Schema, or a failure of the call itself. */
type WireFailure = { readonly _tag: 'OperationError'; readonly encoded: unknown } | ClientError

/** What the fake reads of an operation's contract to carry its error. */
interface ErrorContract<E> {
  readonly id: string
  readonly error?: Schema.Codec<E, unknown>
}

/** One operation as the fake serves it: JSON in, JSON out, keyed by the operation's id. */
export interface FakeOperationHandler {
  readonly operation: string
  readonly invoke: (input: unknown) => Effect.Effect<unknown, WireFailure>
  readonly stream: (input: unknown) => Stream.Stream<unknown, WireFailure>
}

/** One call a test can assert on: the operation id, its input as it crossed (JSON), and whether a stream asked to replay. */
export interface FakeKernelCall {
  readonly operation: string
  readonly input: unknown
  readonly replay?: boolean
}

/** The fake client, and every call it received, in order. */
export interface FakeKernelClient {
  readonly layer: Layer.Layer<KernelClient>
  readonly calls: () => ReadonlyArray<FakeKernelCall>
}

const notAnswered = (operation: string): ClientError => ({ _tag: 'OperationDenied', message: `Fake kernel client answers no ${operation}` })

const encodeJson = <A>(schema: Schema.Codec<A, unknown>) => Schema.encodeEffect(Schema.toCodecJson(schema))
const decodeJson = <A>(schema: Schema.Codec<A, unknown>) => Schema.decodeUnknownEffect(Schema.toCodecJson(schema))

/** A handler's failure on the wire: the operation's own error, encoded with its Schema. An operation with no error cannot fail. */
const toWireFailure = <E>(operation: ErrorContract<E>, error: E): Effect.Effect<WireFailure> =>
  operation.error === undefined
    ? Effect.die(new Error(`Fake kernel client: ${operation.id} declares no error, yet its handler failed`))
    : encodeJson(operation.error)(error).pipe(
        Effect.map((encoded): WireFailure => ({ _tag: 'OperationError', encoded })),
        Effect.orDie,
      )

/** Serves a unary operation (`query`, `mutation`) with `run`, which gets the decoded input and may fail with the operation's error. */
export const answerOperation = <I, O, E>(
  operation: OperationDef<I, O, E, 'query' | 'mutation'>,
  run: (input: I) => Effect.Effect<O, E>,
): FakeOperationHandler => ({
  operation: operation.id,
  invoke: input =>
    Effect.gen(function* () {
      const decoded = yield* decodeJson(operation.input)(input).pipe(Effect.orDie)
      const output = yield* run(decoded).pipe(Effect.catch(error => Effect.flatMap(toWireFailure(operation, error), Effect.fail)))
      return yield* encodeJson(operation.output)(output).pipe(Effect.orDie)
    }),
  stream: () => Stream.fail(notAnswered(operation.id)),
})

/** Serves a streaming operation (`stream`, `subscription`) with `run`, which gets the decoded input. */
export const streamOperation = <I, O, E>(
  operation: OperationDef<I, O, E, 'stream' | 'subscription'>,
  run: (input: I) => Stream.Stream<O, E>,
): FakeOperationHandler => ({
  operation: operation.id,
  invoke: () => Effect.fail(notAnswered(operation.id)),
  stream: input =>
    Stream.unwrap(Effect.map(decodeJson(operation.input)(input).pipe(Effect.orDie), run)).pipe(
      Stream.mapEffect(element => encodeJson(operation.output)(element).pipe(Effect.orDie)),
      Stream.catch(error => Stream.unwrap(Effect.map(toWireFailure(operation, error), Stream.fail))),
    ),
})

/** The operation's own error back from the wire, decoded with its Schema. */
const fromWireFailure = <E>(operation: ErrorContract<E>, failure: WireFailure): Effect.Effect<never, E | ClientError> => {
  if (failure._tag !== 'OperationError') {
    return Effect.fail(failure)
  }
  return operation.error === undefined
    ? Effect.die(new Error(`Fake kernel client: ${operation.id} declares no error, yet it failed`))
    : Effect.flatMap(decodeJson(operation.error)(failure.encoded).pipe(Effect.orDie), Effect.fail)
}

/** Builds a fake `KernelClient` from the handlers a test gives. */
export const makeFakeKernelClient = (handlers: ReadonlyArray<FakeOperationHandler>): FakeKernelClient => {
  const calls: Array<FakeKernelCall> = []
  const byOperation = new Map(handlers.map(handler => [handler.operation, handler]))

  const client: TransportClient = {
    invoke: (operation, input) =>
      Effect.gen(function* () {
        const sent = yield* encodeJson(operation.input)(input).pipe(Effect.orDie)
        calls.push({ operation: operation.id, input: sent })
        const handler = byOperation.get(operation.id)
        if (handler === undefined) {
          return yield* Effect.fail(notAnswered(operation.id))
        }
        const answer = yield* handler.invoke(sent).pipe(Effect.catch(error => fromWireFailure(operation, error)))
        return yield* decodeJson(operation.output)(answer).pipe(Effect.orDie)
      }),
    stream: <I, O, E>(
      operation: OperationDef<I, O, E, 'stream' | 'subscription'>,
      input: I,
      options?: { readonly replay?: boolean },
    ): Stream.Stream<O, E | ClientError> =>
      Stream.unwrap(
        Effect.gen(function* () {
          const sent = yield* encodeJson(operation.input)(input).pipe(Effect.orDie)
          calls.push({ operation: operation.id, input: sent, ...(options?.replay === undefined ? null : { replay: options.replay }) })
          const handler = byOperation.get(operation.id)
          return handler === undefined
            ? Stream.fail<E | ClientError>(notAnswered(operation.id))
            : handler.stream(sent).pipe(
                Stream.catch(error => Stream.unwrap(Effect.map(Effect.flip(fromWireFailure(operation, error)), Stream.fail))),
                Stream.mapEffect(element => decodeJson(operation.output)(element).pipe(Effect.orDie)),
              )
        }),
      ),
  }

  return { layer: Layer.succeed(KernelClient, client), calls: () => [...calls] }
}
