import { Effect, Fiber } from 'effect'

export const runPullRequestWrite = <A, E, R>(operation: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const detached = yield* Effect.forkDetach(Effect.exit(operation))
    const exit = yield* Fiber.join(detached)
    return yield* exit
  })
