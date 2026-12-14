import { Option, Schema } from 'effect'
import { ThreadId } from '../../../plugin/domain/thread-pull-request-link.ts'

/**
 * The Linked pull requests panel's params (`THREAD_PULL_REQUESTS_PANEL_PARAMS`): the thread it shows, as NOTREcode fills
 * it (from the header's launcher, or the focused thread) and the layout hands it back to the body, as text.
 */

const decodePanelParams = Schema.decodeUnknownOption(Schema.Struct({ threadId: ThreadId }))

/** The thread the panel's params name; none when `threadId` is missing or empty (the panel then says so). */
export const readThreadPullRequestsPanelParams = (params: Readonly<Record<string, string>>): Option.Option<ThreadId> =>
  Option.map(decodePanelParams(params), decoded => decoded.threadId)
