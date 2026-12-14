import { Schema } from 'effect'

/** An action on a pull request that a forge may support: what a view offers a button for. */
export const ForgeAction = Schema.Literals(['merge', 'ready', 'close', 'reopen'])
export type ForgeAction = typeof ForgeAction.Type

/** How a merge lands on the base branch. */
export const MergeMethod = Schema.Literals(['merge', 'squash', 'rebase'])
export type MergeMethod = typeof MergeMethod.Type

/**
 * What a forge supports, whatever the repository or the viewer: the actions it can run and the merge methods it
 * knows. Views gate their controls on it; a repository or a viewer may permit less (`PermittedPullRequestActions`).
 */
export const ForgeCapabilities = Schema.Struct({
  actions: Schema.Array(ForgeAction),
  mergeMethods: Schema.Array(MergeMethod),
})
export type ForgeCapabilities = typeof ForgeCapabilities.Type

/**
 * What the viewer may do to one pull request: the forge's capabilities narrowed by the repository's settings (its
 * allowed merge methods) and the viewer's permissions.
 */
export interface PermittedPullRequestActions {
  readonly actions: ReadonlyArray<ForgeAction>
  readonly mergeMethods: ReadonlyArray<MergeMethod>
}

/**
 * What the viewer may do to one pull request: the forge's actions the viewer's permissions allow, and the forge's merge
 * methods the repository allows, each in the forge's order. A view gates its controls on the result.
 */
export const permittedPullRequestActions = (
  capabilities: ForgeCapabilities,
  merge: { readonly viewerPermissions: ReadonlyArray<ForgeAction>; readonly allowedMergeMethods: ReadonlyArray<MergeMethod> },
): PermittedPullRequestActions => ({
  actions: capabilities.actions.filter(action => merge.viewerPermissions.includes(action)),
  mergeMethods: capabilities.mergeMethods.filter(method => merge.allowedMergeMethods.includes(method)),
})
