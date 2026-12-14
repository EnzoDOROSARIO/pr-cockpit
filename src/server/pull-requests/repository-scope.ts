import { Effect, Option } from 'effect'
import type { PullRequestListProblem, RepositoryInScope } from '../../contracts/pull-request-list-contract.ts'
import { repositoryKey } from '../../domain/forge-repository.ts'
import type { ProjectRef, RepositoryRef } from '../../domain/forge-repository.ts'
import type { ForgeRegistryShape } from '../forge/forge-registry.ts'
import type { ForgeStrategy } from '../forge/forge-strategy.ts'
import type { RepositoriesShape } from '../repositories/repositories.ts'

/** The repositories of one forge that the list searches. */
export interface ForgeSearchScope {
  readonly strategy: ForgeStrategy
  readonly repositories: ReadonlyArray<RepositoryRef>
}

/** Which repositories the PR list covers, and what it could not cover. */
export interface RepositoryScope {
  /** Every repository found, deduplicated, in the order the projects name them, each fork followed by its parent. */
  readonly repositories: ReadonlyArray<RepositoryInScope>
  /** What to search, one entry per forge host, in the order the hosts first appear. */
  readonly searches: ReadonlyArray<ForgeSearchScope>
  readonly problems: ReadonlyArray<PullRequestListProblem>
}

/** At most this many `git` processes or fork lookups at once. */
const SCOPE_CONCURRENCY = 8

interface MutableRepositoryInScope {
  readonly repository: RepositoryRef
  readonly projects: Array<ProjectRef>
  forkParent: RepositoryRef | null
}

/**
 * Works out the repositories the list covers: each project's `origin` (read with git), deduplicated across projects,
 * plus the parent of every fork (asked of the forge), attributed to the fork's projects. A project whose origin cannot
 * be read, a host no forge strategy serves, and a repository the forge does not show are reported, not searched.
 * A fork lookup that fails otherwise (sign-in, network) is skipped: the search on that forge reports the same failure.
 */
export const resolveRepositoryScope = Effect.fnUntraced(function* (
  projects: ReadonlyArray<ProjectRef>,
  repositories: RepositoriesShape,
  registry: ForgeRegistryShape,
) {
  const problems: Array<PullRequestListProblem> = []
  const byKey = new Map<string, MutableRepositoryInScope>()
  const addRepository = (repository: RepositoryRef, owners: ReadonlyArray<ProjectRef>): MutableRepositoryInScope => {
    const existing = byKey.get(repositoryKey(repository)) ?? { repository, projects: [], forkParent: null }
    byKey.set(repositoryKey(repository), existing)
    existing.projects.push(...owners.filter(owner => !existing.projects.some(project => project.path === owner.path)))
    return existing
  }

  const origins = yield* Effect.forEach(projects, project => Effect.result(repositories.originOf(project.path)), { concurrency: SCOPE_CONCURRENCY })
  projects.forEach((project, index) => {
    const origin = origins[index]
    if (origin?._tag === 'Success') {
      addRepository(origin.success, [project])
    } else if (origin?._tag === 'Failure') {
      problems.push({ _tag: 'RepositoryUnreadable', project, reason: origin.failure.reason, message: origin.failure.message })
    }
  })

  const supported: Array<{ readonly scoped: MutableRepositoryInScope; readonly strategy: ForgeStrategy }> = []
  for (const scoped of byKey.values()) {
    Option.match(registry.strategyFor(scoped.repository.host), {
      onNone: () =>
        problems.push({
          _tag: 'UnsupportedHost',
          repository: scoped.repository,
          projects: scoped.projects,
          message: `No forge strategy serves ${scoped.repository.host}: its pull requests are not listed`,
        }),
      onSome: strategy => supported.push({ scoped, strategy }),
    })
  }

  const parents = yield* Effect.forEach(supported, ({ scoped, strategy }) => Effect.result(strategy.forkParent(scoped.repository)), {
    concurrency: SCOPE_CONCURRENCY,
  })
  const unseen = new Set<string>()
  supported.forEach(({ scoped }, index) => {
    const parent = parents[index]
    if (parent?._tag === 'Success' && Option.isSome(parent.success)) {
      scoped.forkParent = parent.success.value
    } else if (parent?._tag === 'Failure' && parent.failure._tag === 'ForgeRepositoryNotFound') {
      unseen.add(repositoryKey(scoped.repository))
      problems.push({ _tag: 'RepositoryNotFound', repository: scoped.repository, projects: scoped.projects, message: parent.failure.message })
    }
  })

  // Each fork is followed by its parent, unless the parent already came earlier as a project's origin.
  const ordered: Array<MutableRepositoryInScope> = []
  const place = (scoped: MutableRepositoryInScope) => {
    if (!ordered.includes(scoped)) {
      ordered.push(scoped)
    }
  }
  // A parent added below is visited too, and is already placed by then.
  for (const scoped of byKey.values()) {
    place(scoped)
    if (scoped.forkParent !== null) {
      place(addRepository(scoped.forkParent, scoped.projects))
    }
  }

  const searches = new Map<string, { readonly strategy: ForgeStrategy; readonly repositories: Array<RepositoryRef> }>()
  for (const scoped of ordered) {
    const strategy = registry.strategyFor(scoped.repository.host)
    if (Option.isNone(strategy) || unseen.has(repositoryKey(scoped.repository))) {
      continue
    }
    const search = searches.get(strategy.value.host) ?? { strategy: strategy.value, repositories: [] }
    searches.set(strategy.value.host, search)
    search.repositories.push(scoped.repository)
  }

  const scope: RepositoryScope = {
    repositories: ordered.map(scoped => ({ repository: scoped.repository, projects: [...scoped.projects], forkParent: scoped.forkParent })),
    searches: [...searches.values()],
    problems,
  }
  return scope
})
