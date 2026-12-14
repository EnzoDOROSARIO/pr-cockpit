/**
 * Test stand-in for `@notrecode/threads/projects` (NOTREcode `plugins/threads/src/projects-contracts.ts` at 5996f265b):
 * the `projects.list` contract the page lends, with the Schemas the host defines it with.
 */
import { Schema } from 'effect'
import { defineOperation } from './kernel-operation.ts'

const KnownProject = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
  addedAt: Schema.NullOr(Schema.Int),
  lastUsedAt: Schema.Int,
  threads: Schema.Int,
  position: Schema.NullOr(Schema.Int),
})

class ThreadsStorageFailure extends Schema.TaggedError<ThreadsStorageFailure, { readonly brand: unique symbol }>()('ThreadsStorageFailure', {
  message: Schema.String,
  hint: Schema.String,
}) {}

export const projectsList = defineOperation({
  id: 'projects.list',
  kind: 'query',
  description: 'The folders threads run in, newest use first. Read-only.',
  input: Schema.Struct({}),
  output: Schema.Struct({ projects: Schema.Array(KnownProject) }),
  error: ThreadsStorageFailure,
})
