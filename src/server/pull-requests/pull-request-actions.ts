import { Context, Effect, Layer, Option } from 'effect'
import type { PullRequestActionOutput, RunPullRequestActionInput } from '../../contracts/pull-request-action-contract.ts'
import { pullRequestActionRefusal } from '../../domain/pull-request-action.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { ForgeRegistry } from '../forge/forge-registry.ts'
import { ThreadPullRequests } from '../thread-links/thread-pull-requests.ts'
import { PullRequestDetails, pullRequestReadFailureOf } from './pull-request-details.ts'
import { PullRequestList } from './pull-request-list.ts'

/**
 * Running an action on a pull request (`prCockpit.pullRequests.runAction`): mark ready, merge. The order is the
 * contract: read the pull request fresh from its forge; refuse what the forge cannot run, what the viewer's permissions
 * do not allow and a merge method the repository does not allow (`pullRequestActionRefusal`), and a merge whose head
 * moved since the person looked, all without asking the forge to act; run it through the forge strategy, which pins a
 * merge to the head the person saw; then, whatever it answered, forget the shared answers about the pull request (its
 * detail, its checks, the list), read the snapshots of the thread links to it again, and signal every open view.
 *
 * It runs only when a person pressed a button in a PR Cockpit view: the operation is a `View` exposure, never an agent tool.
 */
export interface PullRequestActionsShape {
  readonly run: (input: RunPullRequestActionInput) => Effect.Effect<PullRequestActionOutput>
}

/** The pull request actions of this plugin generation. */
export class PullRequestActions extends Context.Service<PullRequestActions, PullRequestActionsShape>()('pr-cockpit/server/pull-requests/PullRequestActions') {}

export const makePullRequestActions: Effect.Effect<PullRequestActionsShape, never, ForgeRegistry | PullRequestDetails | PullRequestList | ThreadPullRequests> =
  Effect.gen(function* () {
    const registry = yield* ForgeRegistry
    const details = yield* PullRequestDetails
    const pullRequestList = yield* PullRequestList
    const threadPullRequests = yield* ThreadPullRequests

    /**
     * After an action (or a refusal found on the fresh read): the list's and the pull request's shared answers go, the
     * refresh signals every open view, and the thread links to it are read again. A link store failure is logged: the
     * action itself is done.
     */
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

/** The pull request actions, with the forges, the pull request details, the PR list and the thread links still to provide. */
export const layerPullRequestActions = Layer.effect(PullRequestActions, makePullRequestActions)
