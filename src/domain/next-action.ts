import { Schema } from 'effect'
import type { PermittedPullRequestActions } from './forge-capabilities.ts'
import type { PullRequestListEntry } from './pull-request.ts'

/** The one thing to do next on a pull request: resolve its conflicts, mark it ready, fix its checks, merge it, or nothing. */
export const NextPullRequestAction = Schema.Literals(['resolve', 'ready', 'fix', 'merge', 'none'])
export type NextPullRequestAction = typeof NextPullRequestAction.Type

/**
 * The next action for a pull request, in this order: closed or merged → none; conflicting → resolve; a draft → ready
 * when the viewer may mark it ready (none otherwise: a draft cannot merge); failing checks → fix; pending checks → none
 * (wait); otherwise merge when merging is permitted and at least one merge method is allowed, none when not.
 */
export const nextPullRequestAction = (
  entry: Pick<PullRequestListEntry, 'state' | 'mergeability' | 'isDraft' | 'checksState'>,
  permitted: PermittedPullRequestActions,
): NextPullRequestAction => {
  if (entry.state !== 'open') {
    return 'none'
  }
  if (entry.mergeability === 'conflicting') {
    return 'resolve'
  }
  if (entry.isDraft) {
    return permitted.actions.includes('ready') ? 'ready' : 'none'
  }
  if (entry.checksState === 'failing') {
    return 'fix'
  }
  if (entry.checksState === 'pending') {
    return 'none'
  }
  return permitted.actions.includes('merge') && permitted.mergeMethods.length > 0 ? 'merge' : 'none'
}
