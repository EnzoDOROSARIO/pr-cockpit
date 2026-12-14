import { Schema } from 'effect'
import type { ChecksState } from './pull-request.ts'

/** How one check (a CI job, a status) on a pull request's head commit ended, or that it has not ended yet. */
export const CheckOutcome = Schema.Literals(['success', 'failure', 'cancelled', 'pending', 'action-required', 'neutral', 'skipped'])
export type CheckOutcome = typeof CheckOutcome.Type

/**
 * Rolls a pull request's checks up into one checks state: any failure or cancellation is failing; otherwise anything
 * still running or waiting for an action is pending; otherwise any success is passing; otherwise (no check, or only
 * skipped and neutral ones) none.
 */
export const rollupChecksState = (outcomes: ReadonlyArray<CheckOutcome>): ChecksState => {
  if (outcomes.some(outcome => outcome === 'failure' || outcome === 'cancelled')) {
    return 'failing'
  }
  if (outcomes.some(outcome => outcome === 'pending' || outcome === 'action-required')) {
    return 'pending'
  }
  return outcomes.includes('success') ? 'passing' : 'none'
}
