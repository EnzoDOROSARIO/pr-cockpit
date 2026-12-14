import { Schema } from 'effect'
import type { Option } from 'effect'
import type { PullRequestPanelParam } from '../../contracts/pr-cockpit-panels.ts'
import { PullRequestTarget, pullRequestTargetKey } from '../../domain/pull-request-target.ts'

export const writePullRequestPanelParams = (target: PullRequestTarget): Readonly<Record<PullRequestPanelParam, string>> => ({
  pullRequest: pullRequestTargetKey(target),
  host: target.host,
  repository: target.repository,
  number: String(target.number),
})

const PullRequestPanelParamsText = Schema.Struct({
  host: Schema.String,
  repository: Schema.String,
  number: Schema.FiniteFromString,
}).pipe(Schema.decodeTo(PullRequestTarget))

const decodePanelParams = Schema.decodeUnknownOption(PullRequestPanelParamsText)

export const readPullRequestPanelParams = (params: Readonly<Record<string, string>>): Option.Option<PullRequestTarget> => decodePanelParams(params)
