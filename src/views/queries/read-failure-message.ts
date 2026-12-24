import type { PullRequestActivityOutput } from '../../contracts/pull-request-activity-contract.ts'

/** Why a read about one pull request found nothing, in one sentence; every read operation fails in these ways. */
export const readFailureMessage = (answer: Exclude<PullRequestActivityOutput, { readonly _tag: 'Found' }>): string => {
  switch (answer._tag) {
    case 'SignInRequired':
      return `${answer.message} ${answer.hint}`
    case 'NotFound':
    case 'UnsupportedHost':
      return answer.message
    case 'ForgeRequestFailed':
      return `${answer.forgeName} could not be read: ${answer.message}`
  }
}
