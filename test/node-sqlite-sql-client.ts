/**
 * An Effect `SqlClient` over an in-memory SQLite database from Node's own `node:sqlite`, for tests of the plugin's SQL
 * (the thread link store and its migrations). NOTREcode hands a plugin its `SqlClient` on its one SQLite database; this
 * is the same dialect and the same client interface, cut down from `@effect/sql-sqlite-node`'s `SqliteClient`
 * (repos/effect/packages/sql/sqlite-node/src/SqliteClient.ts): one connection, statements prepared on each call, no WAL, no
 * backups. Test-only: the files the host loads (the import graph of src/pr-cockpit.plugin.ts) never import `node:*`.
 */
import { DatabaseSync } from 'node:sqlite'
import type { SQLInputValue } from 'node:sqlite'
import { Context, Effect, Layer, Predicate, Semaphore, Stream } from 'effect'
import { Reactivity } from 'effect/reactivity'
import { SqlClient, SqlError, Statement } from 'effect/sql'
import type { SqlConnection } from 'effect/sql'

const failed = (cause: unknown, message: string) => new SqlError.SqlError({ reason: SqlError.classifySqliteError(cause, { message, operation: 'execute' }) })

/** A statement parameter as `node:sqlite` binds it: booleans as 1 and 0, anything it cannot bind as text. */
const sqlValueOf = (value: unknown): SQLInputValue => {
  if (value === null || typeof value === 'number' || typeof value === 'bigint' || typeof value === 'string' || Predicate.isUint8Array(value)) {
    return value
  }
  return typeof value === 'boolean' ? Number(value) : String(value)
}

/** One `node:sqlite` database as a `SqlClient` connection. */
const connectionOf = (database: DatabaseSync): SqlConnection.Connection & { readonly isTransaction: () => boolean } => {
  const prepare = (sql: string) => Effect.try({ try: () => database.prepare(sql), catch: cause => failed(cause, `In-memory SQLite statement failed: ${sql}`) })
  const rowsOf = (sql: string, params: ReadonlyArray<unknown>) =>
    Effect.flatMap(prepare(sql), statement =>
      Effect.try({
        try: () => statement.all(...params.map(sqlValueOf)),
        catch: cause => failed(cause, `In-memory SQLite statement failed: ${sql}`),
      }),
    )
  const raw = (sql: string, params: ReadonlyArray<unknown>) =>
    Effect.flatMap(prepare(sql), (statement): Effect.Effect<unknown, SqlError.SqlError> =>
      Effect.try({
        try: () => (statement.columns().length > 0 ? statement.all(...params.map(sqlValueOf)) : statement.run(...params.map(sqlValueOf))),
        catch: cause => failed(cause, `In-memory SQLite statement failed: ${sql}`),
      }),
    )
  const runValues = (sql: string, params: ReadonlyArray<unknown>) =>
    Effect.flatMap(prepare(sql), statement =>
      Effect.try({
        // Each row's values in column order: what `SqlClient`'s `.values` reads.
        try: (): ReadonlyArray<ReadonlyArray<unknown>> => statement.all(...params.map(sqlValueOf)).map(row => Object.values(row)),
        catch: cause => failed(cause, `In-memory SQLite statement failed: ${sql}`),
      }),
    )
  return {
    isTransaction: () => database.isTransaction,
    execute: (sql, params, transformRows) => (transformRows === undefined ? rowsOf(sql, params) : Effect.map(rowsOf(sql, params), transformRows)),
    executeRaw: (sql, params) => raw(sql, params),
    executeValues: (sql, params) => runValues(sql, params),
    executeValuesUnprepared: (sql, params) => runValues(sql, params),
    executeUnprepared: (sql, params, transformRows) => (transformRows === undefined ? rowsOf(sql, params) : Effect.map(rowsOf(sql, params), transformRows)),
    executeStream: () => Stream.die('In-memory SQLite client does not stream rows'),
  }
}

/** A fresh, empty in-memory database as the `SqlClient` service, closed with the layer. */
export const layerInMemorySqlClient: Layer.Layer<SqlClient.SqlClient> = Layer.effect(
  SqlClient.SqlClient,
  Effect.gen(function* () {
    const database = yield* Effect.acquireRelease(
      Effect.sync(() => new DatabaseSync(':memory:')),
      opened => Effect.sync(() => opened.close()),
    )
    const connection = connectionOf(database)
    const { acquirer, borrower, isTransaction, onCommitFailure, transactionAcquirer } = SqlClient.makeSqliteAcquirers({
      connection: Effect.succeed(connection),
      semaphore: yield* Semaphore.make(1),
      isTransaction: opened => opened.isTransaction(),
    })
    return yield* SqlClient.make({
      driver: 'node-sqlite-in-memory',
      acquirer,
      borrower,
      compiler: Statement.makeCompilerSqlite(),
      transactionAcquirer,
      onCommitFailure,
      isTransaction,
      releaseSavepoint: name => `RELEASE SAVEPOINT ${name}`,
      beginTransaction: 'BEGIN IMMEDIATE',
      spanAttributes: [['db.system.name', 'sqlite']],
    })
  }),
).pipe(Layer.provide(Reactivity.layer))

/** Run one raw statement against the `SqlClient` in a built layer, for test setup outside an SQL effect. */
export const testSqlExecutor = (services: Context.Context<SqlClient.SqlClient>) => {
  const sql = Context.get(services, SqlClient.SqlClient)
  return (statement: string, params: ReadonlyArray<unknown> = []): Effect.Effect<void, unknown> => Effect.asVoid(sql.unsafe(statement, params))
}
