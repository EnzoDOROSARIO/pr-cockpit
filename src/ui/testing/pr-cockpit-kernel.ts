import { projectsList } from '@notrecode/threads/projects'
import { Effect, Option } from 'effect'
import { prCockpitPullRequestsChecks } from '../../../plugin/contracts/pull-request-checks-contract.ts'
import { prCockpitPullRequestsDetail } from '../../../plugin/contracts/pull-request-detail-contract.ts'
import { prCockpitPullRequestsList } from '../../../plugin/contracts/pull-request-list-contract.ts'
import { prCockpitPullRequestsInvalidate, prCockpitPullRequestsRefetchSignals } from '../../../plugin/contracts/pull-request-refresh-contracts.ts'
import type { ProjectRef, RepositoryRef } from '../../../plugin/domain/forge-repository.ts'
import { ForgeRateLimits, makeForgeRateLimits } from '../../../plugin/server/forge/forge-rate-limits.ts'
import { ForgeRegistry, makeForgeRegistry } from '../../../plugin/server/forge/forge-registry.ts'
import { ProjectDirectory } from '../../../plugin/server/projects/project-directory.ts'
import { makePullRequestDetails } from '../../../plugin/server/pull-requests/pull-request-details.ts'
import { makePullRequestList, PullRequestList } from '../../../plugin/server/pull-requests/pull-request-list.ts'
import { makeRefetchSignals, RefetchSignals } from '../../../plugin/server/pull-requests/refetch-signals.ts'
import { Repositories, RepositoryUnreadable } from '../../../plugin/server/repositories/repositories.ts'
import type { InMemoryForgeStrategy } from '../../../plugin/testing/in-memory-forge-strategy.ts'
import { answerOperation, makeFakeKernelClient, streamOperation } from './fake-kernel-client.ts'
import type { FakeKernelClient } from './fake-kernel-client.ts'

/**
 * The views' kernel for tests: PR Cockpit's real server (plugin/server/pull-requests/: the PR list and the pull request
 * details) over in-memory forges, a fixed project list and fixed git origins, answering `prCockpit.pullRequests.list`,
 * `.detail`, `.checks`, `.invalidate` and `.refetchSignals`, and the project list (`projects.list`), wired as the plugin
 * entry wires them, through a `FakeKernelClient` that sends every value as JSON.
 */
export interface PrCockpitKernelOptions {
  readonly projects: ReadonlyArray<ProjectRef>
  /** Each project's origin, by path; a project left out is not a git repository. */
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
    const pullRequestList = yield* makePullRequestList.pipe(
      Effect.provideService(Repositories, repositories),
      Effect.provideService(ForgeRegistry, registry),
      Effect.provideService(RefetchSignals, refetchSignals),
      Effect.provideService(ForgeRateLimits, yield* makeForgeRateLimits),
    )
    const pullRequestDetails = yield* makePullRequestDetails.pipe(
      Effect.provideService(ForgeRegistry, registry),
      Effect.provideService(RefetchSignals, refetchSignals),
      Effect.provideService(PullRequestList, pullRequestList),
    )
    const projectDirectory = ProjectDirectory.of({ listProjects: Effect.succeed(options.projects) })
    return makeFakeKernelClient([
      answerOperation(prCockpitPullRequestsList, input => pullRequestList.list(input).pipe(Effect.provideService(ProjectDirectory, projectDirectory))),
      answerOperation(prCockpitPullRequestsDetail, input => pullRequestDetails.detail(input)),
      answerOperation(prCockpitPullRequestsChecks, input => pullRequestDetails.checks(input)),
      answerOperation(prCockpitPullRequestsInvalidate, input => pullRequestDetails.invalidate(Option.fromUndefinedOr(input.pullRequest))),
      answerOperation(projectsList, () =>
        Effect.succeed({
          projects: options.projects.map((project, index) => ({ ...project, addedAt: null, lastUsedAt: index, threads: 0, position: null })),
        }),
      ),
      streamOperation(prCockpitPullRequestsRefetchSignals, () => refetchSignals.signals),
    ])
  })
