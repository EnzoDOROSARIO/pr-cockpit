import { Context, Effect, Schema } from 'effect'
import type { KernelShape } from '@notrecode/kernel/kernel-service'
import { PrCockpitProjectsUnavailable } from '../../contracts/pull-request-list-contract.ts'
import { ProjectRef } from '../../domain/forge-repository.ts'

export interface ProjectDirectoryShape {
  readonly listProjects: Effect.Effect<ReadonlyArray<ProjectRef>, PrCockpitProjectsUnavailable>
}

export class ProjectDirectory extends Context.Service<ProjectDirectory, ProjectDirectoryShape>()('pr-cockpit/server/projects/ProjectDirectory') {}

const ProjectsListAnswer = Schema.Struct({ projects: Schema.Array(ProjectRef) })
const decodeProjectsListAnswer = Schema.decodeUnknownEffect(ProjectsListAnswer)

const projectsUnavailableHint = 'NOTREcode answers `projects.list` from its threads plugin: check it is enabled with `notre plugins list threads`.'

export const makeKernelProjectDirectory = (kernel: Pick<KernelShape, 'invokeEncoded'>): ProjectDirectoryShape =>
  ProjectDirectory.of({
    listProjects: kernel.invokeEncoded('projects.list', {}).pipe(
      Effect.mapError(
        error => new PrCockpitProjectsUnavailable({ message: `NOTREcode projects unreadable: ${error._tag}: ${error.message}`, hint: projectsUnavailableHint }),
      ),
      Effect.flatMap(answer =>
        decodeProjectsListAnswer(answer).pipe(
          Effect.mapError(
            error =>
              new PrCockpitProjectsUnavailable({
                message: `NOTREcode projects unreadable: unexpected projects.list answer: ${error.message}`,
                hint: projectsUnavailableHint,
              }),
          ),
        ),
      ),
      Effect.map(answer => answer.projects),
      Effect.withSpan('ProjectDirectory.listProjects'),
    ),
  })
