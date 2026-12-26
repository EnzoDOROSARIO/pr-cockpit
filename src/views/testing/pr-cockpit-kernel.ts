import { Effect, Option } from 'effect'
import { prCockpitProjectsList } from '../../contracts/projects-list-contract.ts'
import { prCockpitPullRequestsChecks } from '../../contracts/pull-request-checks-contract.ts'
import { prCockpitPullRequestsDetail } from '../../contracts/pull-request-detail-contract.ts'
import { prCockpitPullRequestsFiles } from '../../contracts/pull-request-files-contract.ts'
import { prCockpitPullRequestsChangedImage } from '../../contracts/pull-request-image-contract.ts'
import { prCockpitPullRequestsFileText } from '../../contracts/pull-request-file-text-contract.ts'
import { prCockpitPullRequestsFileDiff } from '../../contracts/pull-request-file-diff-contract.ts'
import { prCockpitPullRequestsFilterOptions } from '../../contracts/pull-request-filter-options-contract.ts'
import { prCockpitPullRequestsList } from '../../contracts/pull-request-list-contract.ts'
import { prCockpitPullRequestsTimeline } from '../../contracts/pull-request-timeline-contract.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from '../../contracts/pull-request-refresh-contracts.ts'
import type { ProjectRef, RepositoryRef } from '../../domain/forge-repository.ts'
import type { WorkingFolder } from '../../domain/real-projects.ts'
import { ForgeRateLimits, makeForgeRateLimits } from '../../server/forge/forge-rate-limits.ts'
import { ForgeRegistry, makeForgeRegistry } from '../../server/forge/forge-registry.ts'
import { ProjectDirectory } from '../../server/projects/project-directory.ts'
import { makePullRequestDetails } from '../../server/pull-requests/pull-request-details.ts'
import { readPullRequestChangedImage } from '../../server/pull-requests/pull-request-changed-image.ts'
import { readPullRequestFileText } from '../../server/pull-requests/pull-request-file-text.ts'
import { readPullRequestFileDiff } from '../../server/pull-requests/pull-request-file-diff.ts'
import { makePullRequestFilterChoices } from '../../server/pull-requests/pull-request-filter-choices.ts'
import { makePullRequestList, PullRequestList } from '../../server/pull-requests/pull-request-list.ts'
import { makeRefetchSignals, RefetchSignals } from '../../server/pull-requests/refetch-signals.ts'
import { Repositories, RepositoryUnreadable } from '../../server/repositories/repositories.ts'
import type { InMemoryForgeStrategy } from '../../testing/in-memory-forge-strategy.ts'
import { answerOperation, makeFakeKernelClient, streamOperation } from './fake-kernel-client.ts'
import type { FakeKernelClient } from './fake-kernel-client.ts'

export interface PrCockpitKernelOptions {
  readonly projects: ReadonlyArray<ProjectRef>
  readonly workingFolders?: ReadonlyArray<WorkingFolder>
  readonly origins: Readonly<Record<string, RepositoryRef>>
  readonly forges: ReadonlyArray<InMemoryForgeStrategy>
}

export const makePrCockpitKernel = (options: PrCockpitKernelOptions): Effect.Effect<FakeKernelClient> =>
  Effect.gen(function* () {
    const refetchSignals = yield* makeRefetchSignals
    const registry = makeForgeRegistry(options.forges.map(forge => forge.strategy))
    const repositories = Repositories.of({
      originOf: projectPath => {
        const origin = options.origins[projectPath]
        return origin === undefined
          ? Effect.fail(
              new RepositoryUnreadable({ projectPath, reason: 'not-a-repository', message: `Project folder is not a git repository: ${projectPath}` }),
            )
          : Effect.succeed(origin)
      },
    })
    const rateLimits = yield* makeForgeRateLimits
    const pullRequestList = yield* makePullRequestList.pipe(
      Effect.provideService(Repositories, repositories),
      Effect.provideService(ForgeRegistry, registry),
      Effect.provideService(RefetchSignals, refetchSignals),
      Effect.provideService(ForgeRateLimits, rateLimits),
    )
    const pullRequestFilterChoices = yield* makePullRequestFilterChoices.pipe(
      Effect.provideService(Repositories, repositories),
      Effect.provideService(ForgeRegistry, registry),
      Effect.provideService(ForgeRateLimits, rateLimits),
    )
    const pullRequestDetails = yield* makePullRequestDetails.pipe(
      Effect.provideService(ForgeRegistry, registry),
      Effect.provideService(RefetchSignals, refetchSignals),
      Effect.provideService(PullRequestList, pullRequestList),
    )
    const projectDirectory = ProjectDirectory.of({ listProjects: Effect.succeed({ projects: options.projects, workingFolders: options.workingFolders ?? [] }) })
    return makeFakeKernelClient([
      answerOperation(prCockpitPullRequestsList, input => pullRequestList.list(input).pipe(Effect.provideService(ProjectDirectory, projectDirectory))),
      answerOperation(prCockpitPullRequestsFilterOptions, input =>
        pullRequestFilterChoices.options(input).pipe(Effect.provideService(ProjectDirectory, projectDirectory)),
      ),
      answerOperation(prCockpitPullRequestsDetail, input => pullRequestDetails.detail(input)),
      answerOperation(prCockpitPullRequestsChecks, input => pullRequestDetails.checks(input)),
      answerOperation(prCockpitPullRequestsFiles, input => pullRequestDetails.files(input)),
      answerOperation(prCockpitPullRequestsChangedImage, input => readPullRequestChangedImage(registry, input)),
      answerOperation(prCockpitPullRequestsTimeline, input => pullRequestDetails.timeline(input)),
      answerOperation(prCockpitPullRequestsFileText, input => readPullRequestFileText(registry, input)),
      answerOperation(prCockpitPullRequestsFileDiff, input => readPullRequestFileDiff(registry, input)),
      answerOperation(prCockpitPullRequestsInvalidate, input => pullRequestDetails.invalidate(Option.fromUndefinedOr(input.pullRequest))),
      answerOperation(prCockpitProjectsList, () => projectDirectory.listProjects),
      streamOperation(prCockpitPullRequestsRefetchSignals, () => refetchSignals.signals),
    ])
  })
