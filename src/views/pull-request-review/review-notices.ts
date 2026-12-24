import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { css } from '../design/css.ts'
import { ReviewMessage } from './pull-request-review-message.ts'
import { unansweredWriteOf } from './pull-request-review-state.ts'
import type { PullRequestReviewState, ReviewFacts } from './pull-request-review-state.ts'
import { reviewing } from './review-context.ts'
import type { ReviewContext, ReviewH } from './review-context.ts'

const styles = {
  notice: css.class({
    display: 'flex',
    flexDirection: 'column',
    gap: 0.75,
    minWidth: 0,
    padding: 1,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border-strong',
    borderRadius: 'md',
    backgroundColor: 'bg',
    fontFamily: 'sans',
    fontSize: 'sm',
  }),
  text: css.class({ margin: 0, overflowWrap: 'anywhere' }),
  warning: css.class({ margin: 0, color: 'warning-ink', fontSize: 'sm', overflowWrap: 'anywhere' }),
  actions: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }),
}

const ForgeLink = (h: ReviewH, context: ReviewContext) =>
  h.a.class(buttonClasses.ghostSm).attr('href', context.pullRequestUrl).attr('target', '_blank').attr('rel', 'noreferrer').children('Open on the forge')

/** Says that the diff on screen is no longer the newest, and what loads the newest. */
export const NewCommitsNotice = (h: ReviewH, newCommits: Exclude<ReviewFacts['newCommits'], 'none'>) => {
  const loading = newCommits === 'loading'
  return h.div
    .class(styles.notice)
    .attr('role', 'status')
    .attr('data-pr-new-commits', '')
    .children(
      h.p
        .class(styles.text)
        .children(
          'New commits were pushed since this diff was read. Your review is on the commits shown here; loading the new ones keeps your drafts and marks those whose lines changed.',
        ),
      h.div.class(styles.actions).children(
        h.button
          .attr('type', 'button')
          .class(buttonClasses.secondarySm)
          .attr('aria-busy', String(loading))
          .disabled(loading)
          .on('click', reviewing(ReviewMessage.ClickedLoadNewCommits()))
          .children(loading ? 'Loading new commits…' : 'Load new commits'),
      ),
    )
}

/** What was sent under `taskKey` without an answer: the person checks on the forge, then says what becomes of it. */
export const MaybeSentNotice = (h: ReviewH, context: ReviewContext, taskKey: string) =>
  unansweredWriteOf(context.review, taskKey) !== null &&
  h.div
    .class(styles.notice)
    .attr('role', 'status')
    .attr('data-pr-maybe-sent', taskKey)
    .children(
      h.p.class(styles.warning).children('This was sent, but no answer came back: it may already be on the forge. Check there before you send it again.'),
      h.div.class(styles.actions).children(
        ForgeLink(h, context),
        h.button
          .attr('type', 'button')
          .class(buttonClasses.secondarySm)
          .on('click', reviewing(ReviewMessage.ToldWhetherSent({ taskKey, sent: true })))
          .children('It is there'),
        h.button
          .attr('type', 'button')
          .class(buttonClasses.secondarySm)
          .on('click', reviewing(ReviewMessage.ToldWhetherSent({ taskKey, sent: false })))
          .children('It is not there'),
      ),
    )

/** The forge took the reply into the person's own unsubmitted review, where nobody else sees it. */
export const HeldReplyNotice = (h: ReviewH, context: ReviewContext, threadId: string) =>
  context.review.heldReplies.includes(threadId) &&
  h.div
    .class(styles.notice)
    .attr('role', 'status')
    .attr('data-pr-held-reply', threadId)
    .children(
      h.p
        .class(styles.warning)
        .children('Your reply waits in a review you have not submitted on the forge. Nobody else sees it until you submit that review there.'),
      h.div.class(styles.actions).children(ForgeLink(h, context)),
    )

/** What went wrong with keeping the drafts in this browser. */
export const DraftStorageNotices = (h: ReviewH, review: PullRequestReviewState) => [
  review.keepingRefused &&
    h.p
      .key('drafts-not-kept')
      .class(styles.warning)
      .attr('role', 'alert')
      .attr('data-pr-drafts-not-kept', '')
      .children('This browser refused to store your drafts: what you wrote last is lost when this panel closes. Send it or copy it first.'),
  review.setAsideAs !== null &&
    h.p
      .key('drafts-set-aside')
      .class(styles.warning)
      .attr('role', 'status')
      .attr('data-pr-drafts-set-aside', review.setAsideAs)
      .children(
        `The drafts kept earlier for this pull request could not be read. They were set aside in this browser’s storage, under “${review.setAsideAs}”.`,
      ),
]
