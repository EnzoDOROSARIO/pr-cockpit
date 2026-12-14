/**
 * Test stand-in for `@notrecode/storage` (NOTREcode `packages/storage/src/index.ts` at 5996f265b), which NOTREcode
 * provides a plugin file at load time (vitest.config.ts maps the specifier here). `migrate` and `transaction` are copied
 * as the host defines them, so a plugin's migrations run here as they run on the host's SQLite database: in order, in
 * one transaction, recorded in `_migrations`, nothing re-run on a later start. Its types come from
 * types/notrecode-host.d.ts.
 */
import type { Migration } from '@notrecode/storage'
import { Clock, Effect } from 'effect'
import { SqlClient } from 'effect/sql'

/** Runs `effect` in one SQLite transaction; a failure or defect rolls everything back. */
export const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.flatMap(Effect.service(SqlClient.SqlClient), sql => sql.withTransaction(effect))

/** Applies a plugin's pending migrations in order, in one transaction, and records them in `_migrations`. Safe on every start. */
export const migrate = (options: { readonly plugin: string; readonly migrations: ReadonlyArray<Migration> }) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`CREATE TABLE IF NOT EXISTS _migrations (plugin TEXT NOT NULL, id TEXT NOT NULL, applied_at INTEGER NOT NULL, PRIMARY KEY (plugin, id))`
    const recorded = new Set((yield* sql<{ readonly id: string }>`SELECT id FROM _migrations WHERE plugin = ${options.plugin}`).map(row => row.id))
    if (options.migrations.every(migration => recorded.has(migration.id))) {
      return []
    }
    return yield* transaction(
      Effect.gen(function* () {
        const done = new Set((yield* sql<{ readonly id: string }>`SELECT id FROM _migrations WHERE plugin = ${options.plugin}`).map(row => row.id))
        const pending = options.migrations.filter(migration => !done.has(migration.id))
        // Migrations depend on the ones before them, so they run strictly in order, as the host runs them.
        for (const migration of pending) {
          yield* migration.run
          yield* sql`INSERT INTO _migrations (plugin, id, applied_at) VALUES (${options.plugin}, ${migration.id}, ${yield* Clock.currentTimeMillis})`
        }
        return pending.map(migration => migration.id)
      }),
    )
  })
