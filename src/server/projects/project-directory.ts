import { Context, Effect, Schema } from 'effect'
import type { KernelShape } from '@notrecode/kernel/kernel-service'
import { PrCockpitProjectsUnavailable } from '../../contracts/pull-request-list-contract.ts'
import { ProjectRef } from '../../domain/forge-repository.ts'

/** NOTREcode's projects (the folders threads run in): where the PR list looks for repositories. */
export interface ProjectDirectoryShape {
  readonly listProjects: Effect.Effect<ReadonlyArray<ProjectRef>, PrCockpitProjectsUnavailable>
}

/**
 * The project list as the current caller may read it. It is provided per call, from the kernel the operation runs on,
 * so `projects.list` is read with the caller's own rights.
 */
export class ProjectDirectory extends Context.Service<ProjectDirectory, ProjectDirectoryShape>()('pr-cockpit/server/projects/ProjectDirectory') {}

/** What PR Cockpit reads of `projects.list`'s answer (`KnownProject` in NOTREcode's threads plugin has more fields). */
const ProjectsListAnswer = Schema.Struct({ projects: Schema.Array(ProjectRef) })
const decodeProjectsListAnswer = Schema.decodeUnknownEffect(ProjectsListAnswer)

const projectsUnavailableHint = 'NOTREcode answers `projects.list` from its threads plugin: check it is enabled with `notre plugins list threads`.'

/** The project directory behind the kernel's `projects.list`, called by id: PR Cockpit does not import another plugin's contracts. */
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
