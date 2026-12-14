import { IslandEvents } from '@notrecode/web-plugin'
import { sortChecksFailingFirst } from '../../../plugin/domain/pull-request-checks.ts'
import type { PullRequestCheck } from '../../../plugin/domain/pull-request-checks.ts'

/**
 * Handing a pull request's failing checks or its conflicts over to a NOTREcode thread: the prompt, forge-neutral,
 * concrete and short, and the page commands that put it into that thread's message box for the person to read and
 * send. Nothing is ever sent: the agent starts only when the person sends the message. Pure, so both panels and their
 * tests build the same prompt and the same commands.
 */

/** What a prompt names of a pull request. */
export interface PullRequestForPrompt {
  readonly number: number
  readonly title: string
  readonly url: string
  readonly headBranch: string
  readonly baseBranch: string
}

/** A failing check as a prompt lists it. */
export interface FailingCheckForPrompt {
  readonly name: string
  readonly workflow: string | null
  readonly detailsUrl: string | null
}

/** The failed and cancelled checks, as the prompt lists them: failing first, required ones first (`sortChecksFailingFirst`). */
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

/**
 * The Fix checks prompt: the pull request (`#n`, title, address), its failing checks with their details links, and the
 * ask: find out why each fails, fix the cause, run the checks locally, push to the head branch. With no failing check
 * known (the checks could not be read), it points at the pull request's page instead.
 */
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

/** The Resolve conflicts prompt: the pull request, then the ask: bring the head up to date with the base keeping both sides' intent, run the checks, push. */
export const resolveConflictsPrompt = (pullRequest: PullRequestForPrompt): string =>
  [
    pullRequestLine('Resolve the merge conflicts', pullRequest),
    '',
    `Bring the \`${pullRequest.headBranch}\` branch up to date with \`${pullRequest.baseBranch}\` and resolve the conflicts, keeping the intent of both sides. Then run the project’s checks and push \`${pullRequest.headBranch}\`.`,
  ].join('\n')

/**
 * The page command that shows a thread (NOTREcode apps/web/src/web/shell-actions.ts, `thread.open`): a thread open in a
 * tab is focused there, another is shown in the focused thread tab. The page applies it within the same update
 * (`shownNow` in apps/web/src/web/shell/shell-update.ts), so the next command acts on that thread.
 */
export const THREAD_OPEN_PAGE_COMMAND = 'thread.open'

/** The page command that writes into the focused thread's message box and sends nothing (shell-actions.ts, `composer.type`). */
export const COMPOSER_TYPE_PAGE_COMMAND = 'composer.type'

/** A prompt for one thread, and the title the thread's tab takes when it opens (`null`: the page names it). */
export interface ThreadHandoff {
  readonly threadId: string
  readonly threadTitle: string | null
  readonly prompt: string
}

/**
 * What an island emits to hand a prompt over: `thread.open` on the thread, then `composer.type` with the prompt, in that
 * order, as two events of one update. The page runs each as if the person ran it, one after the other; the prompt
 * replaces what the message box held, and nothing is sent.
 */
export const threadHandoffEvents = (handoff: ThreadHandoff): ReadonlyArray<IslandEvents> => [
  IslandEvents.RunCommand({
    command: THREAD_OPEN_PAGE_COMMAND,
    input: handoff.threadTitle === null ? { threadId: handoff.threadId } : { threadId: handoff.threadId, title: handoff.threadTitle },
  }),
  IslandEvents.RunCommand({ command: COMPOSER_TYPE_PAGE_COMMAND, input: { text: handoff.prompt } }),
]
