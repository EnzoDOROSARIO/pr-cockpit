import type { SubmittedReviewState } from './pull-request-activity.ts'
import type { ReviewerState } from './pull-request-detail.ts'

export type VerdictFreshness = 'current' | 'before-latest-commits' | 'unknown-head'

/**
 * Whether a verdict is about the commits the pull request holds now. Commits are compared, never dates: a rebase or a
 * force-push brings commits older than the review. A verdict whose commit the forge no longer has is never `current`.
 * `null` for what is no verdict: a comment, a dismissed review, a request.
 */
export const verdictFreshnessOf = (
  review: { readonly state: ReviewerState | SubmittedReviewState; readonly commitSha: string | null },
  headSha: string | null,
): VerdictFreshness | null => {
  if (review.state !== 'approved' && review.state !== 'changes-requested') {
    return null
  }
  if (headSha === null || headSha === '') {
    return 'unknown-head'
  }
  return review.commitSha === headSha ? 'current' : 'before-latest-commits'
}
