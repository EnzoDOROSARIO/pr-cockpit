import { Context, Effect, Layer, Option } from 'effect'
import type { PullRequestActionOutput, RunPullRequestActionInput } from '../../contracts/pull-request-action-contract.ts'
import { pullRequestActionRefusal } from '../../domain/pull-request-action.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import { ThreadPullRequests } from '../thread-links/thread-pull-requests.ts'
import { PullRequestDetails, pullRequestReadFailureOf } from './pull-request-details.ts'
import { PullRequestList } from './pull-request-list.ts'

export interface PullRequestActionsShape {
  readonly run: (input: RunPullRequestActionInput) => Effect.Effect<PullRequestActionOutput>
}

export class PullRequestActions extends Context.Service<PullRequestActions, PullRequestActionsShape>()('pr-cockpit/server/pull-requests/PullRequestActions') {}

export const makePullRequestActions: Effect.Effect<PullRequestActionsShape, never, ForgeRegistry | PullRequestDetails | PullRequestList | ThreadPullRequests> =
  Effect.gen(function* () {
    const registry = yield* ForgeRegistry
    const details = yield* PullRequestDetails
    const pullRequestList = yield* PullRequestList
    const threadPullRequests = yield* ThreadPullRequests

    const announceActedOn = Effect.fnUntraced(function* (pullRequest: PullRequestTarget) {
      yield* pullRequestList.forgetAnswers
      yield* details.invalidate(Option.some(pullRequest))
      yield* threadPullRequests.refreshLinkedSnapshots(pullRequest).pipe(
        Effect.tapError(error => Effect.logWarning('PR Cockpit pull request action: thread link snapshots not read again', error.message)),
        Effect.ignore,
      )
    })

    const run = Effect.fn('PullRequestActions.run')(function* ({ pullRequest, action }: RunPullRequestActionInput) {
      const strategy = registry.strategyFor(pullRequest.host)
      if (Option.isNone(strategy)) {
        return {
          _tag: 'UnsupportedHost',
          host: pullRequest.host,
          message: `No forge PR Cockpit knows serves ${pullRequest.host}`,
        } satisfies PullRequestActionOutput
      }
      const fresh = yield* details.readFreshDetail(pullRequest)
      if (fresh._tag !== 'Found') {
        return fresh
      }
      const { detail } = fresh
      const refusal = pullRequestActionRefusal(action, {
        capabilities: strategy.value.capabilities,
        merge: detail.merge,
        forgeName: strategy.value.forgeName,
        number: detail.number,
      })
      if (refusal !== null) {
        yield* announceActedOn(pullRequest)
        return { _tag: 'NotPermitted', message: refusal } satisfies PullRequestActionOutput
      }
      if (action._tag === 'merge' && detail.headSha !== action.expectedHeadSha) {
        yield* announceActedOn(pullRequest)
        return { _tag: 'HeadMoved', headSha: detail.headSha } satisfies PullRequestActionOutput
      }
      const result = yield* Effect.result(strategy.value.runAction(pullRequest, action))
      yield* announceActedOn(pullRequest)
      if (result._tag === 'Failure') {
        return pullRequestReadFailureOf(strategy.value, result.failure)
      }
      const output: PullRequestActionOutput = result.success
      return output
    })

    return PullRequestActions.of({ run })
  })

export const layerPullRequestActions = Layer.effect(PullRequestActions, makePullRequestActions)
