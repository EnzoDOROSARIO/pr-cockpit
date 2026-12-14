import { projectsList } from '@notrecode/threads/projects'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import type { ProjectRef } from '../../../plugin/domain/forge-repository.ts'

/**
 * The NOTREcode projects (`projects.list`, the contract the page lends from the threads plugin), as the options of the
 * PR list's project filter: every project, whichever one the list is filtered to.
 */

/** The project list could not be read; the filter then offers only what the list answer names. */
export class ProjectListUnreadable extends Schema.TaggedError<ProjectListUnreadable, { readonly brand: unique symbol }>()('ProjectListUnreadable', {
  message: Schema.String,
}) {}

/** Reads every NOTREcode project, in the order NOTREcode lists them. */
export const readProjects = Effect.fn('readProjects')(function* () {
  const client = yield* KernelClient
  const { projects } = yield* client.invoke(projectsList, {}).pipe(Effect.mapError(error => new ProjectListUnreadable({ message: explainError(error).text })))
  return projects.map((project): ProjectRef => ({ path: project.path, name: project.name }))
})
