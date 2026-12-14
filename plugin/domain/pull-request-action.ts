import { Schema } from 'effect'
import { MergeMethod } from './forge-capabilities.ts'
import type { ForgeAction, ForgeCapabilities } from './forge-capabilities.ts'
import type { PullRequestMergeFacts } from './pull-request-detail.ts'

/**
 * Actions a person runs on a pull request through its forge, in forge-neutral terms: what a view asks for
 * (`prCockpit.pullRequests.runAction`), what a forge strategy runs (`ForgeStrategy.runAction`) and what it answered.
 * Each action's tag is the `ForgeAction` a forge's capabilities and a viewer's permissions name, so gating an action is
 * one lookup. Like every module under plugin/domain/, it imports from `effect` only what the NOTREcode page lends a
 * prebuilt island.
 *
 * Today: `ready` (mark a draft ready for review) and `merge` (with a method, pinned to the head commit the person saw).
 * Another action (close, reopen, convert to draft, update the branch, auto-merge) is one more case here, one more
 * `ForgeAction`, and one more branch in each strategy: callers pass an action and read a result, whichever it is.
 */

/**
 * One action on a pull request. A merge names its method and the head commit the person saw when they confirmed it
 * (`expectedHeadSha`): the forge refuses the merge when the head moved since, so nobody merges commits they did not see.
 */
export const PullRequestAction = Schema.TaggedUnion({
  ready: {},
  merge: {
    method: MergeMethod,
    expectedHeadSha: Schema.NonEmptyString.annotate({ description: 'The head commit the person saw; the forge refuses the merge when the head moved.' }),
  },
})
export type PullRequestAction = typeof PullRequestAction.Type

/** The forge action an action needs: what capabilities and viewer permissions gate it on (a compile error if a case is not a `ForgeAction`). */
export const forgeActionOfPullRequestAction = (action: PullRequestAction): ForgeAction => action._tag

/**
 * What a forge answered to an action it was asked to run: done; refused because the head moved since the person looked
 * (with the new head commit); refused because the viewer may not run it; or refused for another reason the forge gave,
 * such as a conflict or the repository's rules (`Blocked`). A sign-in or a forge that failed is the strategy's error.
 */
export const PullRequestActionResult = Schema.TaggedUnion({
  Done: {},
  HeadMoved: { headSha: Schema.String },
  NotPermitted: { message: Schema.String },
  Blocked: { message: Schema.String },
})
export type PullRequestActionResult = typeof PullRequestActionResult.Type

/** How a refusal names an action: "merge", "mark … ready for review". */
const actionVerbs: Readonly<Record<PullRequestAction['_tag'], { readonly any: string; readonly one: (number: number) => string }>> = {
  ready: { any: 'mark a pull request ready for review', one: number => `mark #${number} ready for review` },
  merge: { any: 'merge a pull request', one: number => `merge #${number}` },
}

/** A merge method as a refusal names what the repository does not allow, and what it may use instead. */
const mergeMethodWords: Readonly<Record<MergeMethod, { readonly refused: string; readonly usable: string }>> = {
  merge: { refused: 'merge commits', usable: 'a merge commit' },
  squash: { refused: 'squash merges', usable: 'squash' },
  rebase: { refused: 'rebase merges', usable: 'rebase' },
}

/**
 * Why PR Cockpit refuses an action before it asks the forge, or `null` when it may run: the forge cannot run it, the
 * viewer's permissions on this pull request do not allow it, or (a merge) its method is not one the repository allows
 * and the forge knows. The server checks it on a fresh read; a view hides the control already.
 */
export const pullRequestActionRefusal = (
  action: PullRequestAction,
  context: {
    readonly capabilities: ForgeCapabilities
    readonly merge: PullRequestMergeFacts
    readonly forgeName: string
    /** The pull request's number, for the refusal's words. */
    readonly number: number
  },
): string | null => {
  const needed = forgeActionOfPullRequestAction(action)
  const verb = actionVerbs[action._tag]
  if (!context.capabilities.actions.includes(needed)) {
    return `${context.forgeName} cannot ${verb.any} from PR Cockpit.`
  }
  if (!context.merge.viewerPermissions.includes(needed)) {
    return `Your ${context.forgeName} permissions do not let you ${verb.one(context.number)}.`
  }
  if (action._tag !== 'merge') {
    return null
  }
  const usable = context.capabilities.mergeMethods.filter(method => context.merge.allowedMergeMethods.includes(method))
  if (usable.includes(action.method)) {
    return null
  }
  const instead = usable.length === 0 ? 'it allows no merge method' : `use ${usable.map(method => mergeMethodWords[method].usable).join(' or ')}`
  return `This repository does not allow ${mergeMethodWords[action.method].refused}: ${instead}.`
}
