import { Schema } from 'effect'
import type { Option } from 'effect'
import type { PullRequestPanelParam } from '../../../plugin/contracts/pr-cockpit-panels.ts'
import { PullRequestTarget, pullRequestTargetKey } from '../../../plugin/domain/pull-request-target.ts'

/**
 * The Pull request panel's params (`PULL_REQUEST_PANEL_PARAMS`): the pull request it shows, as the panel that opens it
 * writes them (`IslandEvents.OpenPanel`) and as the layout hands them back to the body, as text (`IslandParams`).
 */

/** The params a target opens the Pull request panel with: `pullRequest` (its instance key), `host`, `repository`, `number`. */
export const writePullRequestPanelParams = (target: PullRequestTarget): Readonly<Record<PullRequestPanelParam, string>> => ({
  pullRequest: pullRequestTargetKey(target),
  host: target.host,
  repository: target.repository,
  number: String(target.number),
})

/** `host`, `repository` and `number` as the layout hands them back: text, the number included. */
const PullRequestPanelParamsText = Schema.Struct({
  host: Schema.String,
  repository: Schema.String,
  number: Schema.FiniteFromString,
}).pipe(Schema.decodeTo(PullRequestTarget))

const decodePanelParams = Schema.decodeUnknownOption(PullRequestPanelParamsText)

/** The pull request the panel's params name; none when one is missing or malformed (the panel then says so). */
export const readPullRequestPanelParams = (params: Readonly<Record<string, string>>): Option.Option<PullRequestTarget> => decodePanelParams(params)
