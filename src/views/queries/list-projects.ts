import { projectsList } from '@notrecode/threads/projects'
import { KernelClient } from '@notrecode/web-plugin/client'
import { explainError } from '@notrecode/web-plugin/errors'
import { Effect, Schema } from 'effect'
import type { ProjectRef } from '../../domain/forge-repository.ts'

export class ProjectListUnreadable extends Schema.TaggedError<ProjectListUnreadable, { readonly brand: unique symbol }>()('ProjectListUnreadable', {
  message: Schema.String,
}) {}

export const readProjects = Effect.fn('readProjects')(function* () {
  const client = yield* KernelClient
  const { projects } = yield* client.invoke(projectsList, {}).pipe(Effect.mapError(error => new ProjectListUnreadable({ message: explainError(error).text })))
  return projects.map((project): ProjectRef => ({ path: project.path, name: project.name }))
})
