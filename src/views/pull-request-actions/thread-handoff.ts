import { IslandEvents } from '@notrecode/web-plugin'
import { BRANCH_REMOTE } from '../../domain/pull-request-branch-checkout.ts'
import type { CheckoutVcs } from '../../domain/pull-request-branch-checkout.ts'
import { sortChecksFailingFirst } from '../../domain/pull-request-checks.ts'
import type { PullRequestCheck } from '../../domain/pull-request-checks.ts'

export interface PullRequestForPrompt {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly headBranch: string
  readonly baseBranch: string
}

export interface FailingCheckForPrompt {
  readonly name: string
  readonly workflow: string | null
  readonly detailsUrl: string | null
}

export const failingChecksOf = (checks: ReadonlyArray<PullRequestCheck>): ReadonlyArray<FailingCheckForPrompt> =>
  sortChecksFailingFirst(checks)
    .filter(check => check.status === 'failure' || check.status === 'cancelled')
    .map(check => ({ name: check.name, workflow: check.workflow, detailsUrl: check.detailsUrl }))

const pullRequestLine = (verb: string, pullRequest: PullRequestForPrompt) =>
  `${verb} on pull request #${pullRequest.number} "${pullRequest.title}": ${pullRequest.url}`

const checkLine = (check: FailingCheckForPrompt) => {
  const name = check.workflow === null ? check.name : `${check.workflow} / ${check.name}`
  return check.detailsUrl === null ? `- ${name}` : `- ${name}: ${check.detailsUrl}`
}

export const fixChecksPrompt = (pullRequest: PullRequestForPrompt, failingChecks: ReadonlyArray<FailingCheckForPrompt>): string => {
  const ask = `Find out why each one fails, fix the cause, run the checks locally where you can, then push the fix to the \`${pullRequest.headBranch}\` branch.`
  return [
    pullRequestLine('Fix the failing checks', pullRequest),
    '',
    ...(failingChecks.length === 0
      ? [`The failing checks are listed on the pull request’s page. ${ask}`]
      : ['Failing checks:', ...failingChecks.map(checkLine), '', ask]),
  ].join('\n')
}

export const resolveConflictsPrompt = (pullRequest: PullRequestForPrompt): string =>
  [
    pullRequestLine('Resolve the merge conflicts', pullRequest),
    '',
    `Bring the \`${pullRequest.headBranch}\` branch up to date with \`${pullRequest.baseBranch}\` and resolve the conflicts, keeping the intent of both sides. Then run the project’s checks and push \`${pullRequest.headBranch}\`.`,
  ].join('\n')

export interface PullRequestCheckoutForPrompt {
  readonly vcs: CheckoutVcs
  readonly base: string
}

const pushInstructionOf = (headBranch: string, checkout: PullRequestCheckoutForPrompt): string =>
  checkout.vcs === 'git'
    ? `push your commits with \`git push ${BRANCH_REMOTE} HEAD:${headBranch}\` to update the pull request.`
    : `to update the pull request, track and move the \`${headBranch}\` bookmark onto your work (\`jj bookmark track ${headBranch}@${BRANCH_REMOTE}\`, \`jj bookmark set ${headBranch} -r <revision>\`), then run \`jj git push --bookmark ${headBranch}\`.`

export const pullRequestThreadPrompt = (pullRequest: PullRequestForPrompt, checkout: PullRequestCheckoutForPrompt): string =>
  [
    pullRequestLine('Work', pullRequest),
    '',
    `This thread’s workspace starts from \`${checkout.base}\`, the pull request’s branch, on a ${checkout.vcs === 'git' ? 'branch' : 'change'} of its own: ${pushInstructionOf(pullRequest.headBranch, checkout)}`,
    '',
    '',
  ].join('\n')

/**
 * The page command that shows a thread (NOTREcode apps/web/src/web/shell-actions.ts, `thread.open`): a thread open in a
 * tab is focused there, another is shown in the focused thread tab. The page applies it within the same update
 * (`shownNow` in apps/web/src/web/shell/shell-update.ts), so the next command acts on that thread.
 */
export const THREAD_OPEN_PAGE_COMMAND = 'thread.open'

/** The page command that writes into the focused thread's message box and sends nothing (shell-actions.ts, `composer.type`). */
export const COMPOSER_TYPE_PAGE_COMMAND = 'composer.type'

export interface ThreadHandoff {
  readonly threadId: string
  readonly threadTitle: string | null
  readonly prompt: string
}

/** The page runs the commands of one update one after the other, each as if the person ran it. */
export const threadHandoffEvents = (handoff: ThreadHandoff): ReadonlyArray<IslandEvents> => [
  IslandEvents.RunCommand({
    command: THREAD_OPEN_PAGE_COMMAND,
    input: handoff.threadTitle === null ? { threadId: handoff.threadId } : { threadId: handoff.threadId, title: handoff.threadTitle },
  }),
  IslandEvents.RunCommand({ command: COMPOSER_TYPE_PAGE_COMMAND, input: { text: handoff.prompt } }),
]
