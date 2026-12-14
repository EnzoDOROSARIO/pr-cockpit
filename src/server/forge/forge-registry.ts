import { Context, Option } from 'effect'
import type { ForgeHost } from '../../domain/forge-repository.ts'
import type { ForgeStrategy } from './forge-strategy.ts'

/** Picks the forge strategy that serves a repository's host. */
export interface ForgeRegistryShape {
  /** The strategy for a host; none for a host no strategy serves (the repository is then reported unsupported). */
  readonly strategyFor: (host: ForgeHost) => Option.Option<ForgeStrategy>
  /** Every strategy, one per host. */
  readonly strategies: () => ReadonlyArray<ForgeStrategy>
}

/** The forge strategies this generation of the plugin knows, by host. */
export class ForgeRegistry extends Context.Service<ForgeRegistry, ForgeRegistryShape>()('pr-cockpit/server/forge/ForgeRegistry') {}

/** A registry over a fixed set of strategies, one per host (`github.com` → the GitHub strategy). */
export const makeForgeRegistry = (strategies: ReadonlyArray<ForgeStrategy>): ForgeRegistryShape => {
  const byHost = new Map(strategies.map(strategy => [strategy.host, strategy]))
  return ForgeRegistry.of({
    strategyFor: host => Option.fromNullishOr(byHost.get(host)),
    strategies: () => strategies,
  })
}
