import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { ThreadPullRequestBadge } from '../domain/current-pull-request.ts'
import { ForgeCapabilities } from '../domain/forge-capabilities.ts'
import { ForgeHost } from '../domain/forge-repository.ts'
import { ForgeSignIn } from '../domain/forge-sign-in.ts'
import { PullRequestTarget } from '../domain/pull-request-target.ts'
import { PullRequestLinkSource, ThreadId, ThreadPullRequestLink } from '../domain/thread-pull-request-link.ts'

/**
 * `prCockpit.threads.*`: a NOTREcode thread's linked pull requests, for the thread panel, the thread header's launcher
 * and the thread list's row badges. Views import these Schemas to call them and decode their answers; the server
 * implements them in src/server/thread-links/.
 */

/** The thread links could not be read or written (the link store, or NOTREcode's threads): what failed, and what to try. */
export class PrCockpitThreadLinksUnavailable extends Schema.TaggedError<PrCockpitThreadLinksUnavailable, { readonly brand: unique symbol }>()(
  'PrCockpitThreadLinksUnavailable',
  { message: Schema.String, hint: Schema.String },
) {}

/** The forge a link's pull request lives on, as the panel names it ("Open on GitHub") and gates its actions on it. */
export const LinkedPullRequestForge = Schema.Struct({
  forgeName: Schema.String,
  capabilities: ForgeCapabilities,
})
export type LinkedPullRequestForge = typeof LinkedPullRequestForge.Type

/** One linked pull request as the thread panel lists it: the link, and its forge (`null` for a host no forge strategy serves). */
export const ThreadPullRequestEntry = Schema.Struct({
  link: ThreadPullRequestLink,
  forge: Schema.NullOr(LinkedPullRequestForge),
})
export type ThreadPullRequestEntry = typeof ThreadPullRequestEntry.Type

/** A thread's current pull request (`currentPullRequestOf`) and how many other linked ones are open. */
export const CurrentThreadPullRequest = Schema.Struct({
  pullRequest: PullRequestTarget,
  otherOpenCount: Schema.Int,
})
export type CurrentThreadPullRequest = typeof CurrentThreadPullRequest.Type

/** `prCockpit.threads.pullRequests`'s answer: the thread's links, or no such thread. */
export const ThreadPullRequestsOutput = Schema.TaggedUnion({
  Listed: {
    threadId: ThreadId,
    /** The current pull request first, then the other open ones, then the rest, each most recently updated first. */
    entries: Schema.Array(ThreadPullRequestEntry),
    current: Schema.NullOr(CurrentThreadPullRequest),
    /** The forges of these pull requests that need the viewer to sign in before their pull requests can be read again. */
    signIn: Schema.Array(ForgeSignIn),
  },
  ThreadNotFound: { message: Schema.String },
})
export type ThreadPullRequestsOutput = typeof ThreadPullRequestsOutput.Type

export const prCockpitThreadsPullRequests = defineOperation({
  id: 'prCockpit.threads.pullRequests',
  kind: 'query',
  description:
    'The pull requests linked to one NOTREcode thread for the PR Cockpit thread panel: each link (found from the thread’s branch or linked by hand) with the last facts read from its forge, the current pull request, and the forges that need a sign-in. Read-only.',
  input: Schema.Struct({ threadId: ThreadId }),
  output: ThreadPullRequestsOutput,
  error: PrCockpitThreadLinksUnavailable,
})

/** `prCockpit.threads.linkPullRequest`'s input: the thread, and what the person typed (a pull request's address, `#42` or `42`). */
export const LinkThreadPullRequestInput = Schema.Struct({
  threadId: ThreadId,
  text: Schema.String.annotate({ description: 'A pull request’s web address, or its number (`#42`, `42`) in the thread’s project repository.' }),
})
export type LinkThreadPullRequestInput = typeof LinkThreadPullRequestInput.Type

/** What linking did, or why it refused: each refusal's `message` is what the link dialog shows under its field. */
export const LinkThreadPullRequestOutput = Schema.TaggedUnion({
  /** Linked, read once from the forge; `revived` when it brings back a link found from the branch that was dismissed. */
  Linked: { link: ThreadPullRequestLink, revived: Schema.Boolean },
  AlreadyLinked: { link: ThreadPullRequestLink, message: Schema.String },
  /** The text is neither a pull request's address nor a number. */
  InvalidText: { message: Schema.String },
  /** The address is on a host no forge strategy serves. */
  UnsupportedHost: { host: ForgeHost, message: Schema.String },
  /** A number, but the thread has no project, or its project has no repository a forge serves. */
  NoProjectRepository: { message: Schema.String },
  PullRequestNotFound: { message: Schema.String },
  SignInRequired: ForgeSignIn.fields,
  ForgeRequestFailed: { host: ForgeHost, forgeName: Schema.String, message: Schema.String },
  ThreadNotFound: { message: Schema.String },
})
export type LinkThreadPullRequestOutput = typeof LinkThreadPullRequestOutput.Type

export const prCockpitThreadsLinkPullRequest = defineOperation({
  id: 'prCockpit.threads.linkPullRequest',
  kind: 'mutation',
  description:
    'Links a pull request to a NOTREcode thread for PR Cockpit, from its web address or its number in the thread’s project repository (the parent repository first when the project is a fork), after reading it from its forge; answers the link, or why it refused. Runs only when the user asked.',
  input: LinkThreadPullRequestInput,
  output: LinkThreadPullRequestOutput,
  error: PrCockpitThreadLinksUnavailable,
})

/** `prCockpit.threads.unlinkPullRequest`'s input: the thread and the pull request. */
export const UnlinkThreadPullRequestInput = Schema.Struct({ threadId: ThreadId, pullRequest: PullRequestTarget })
export type UnlinkThreadPullRequestInput = typeof UnlinkThreadPullRequestInput.Type

/** What unlinking did: a link made by hand is deleted, a branch link is dismissed (the sweep will not add it again). */
export const UnlinkThreadPullRequestOutput = Schema.TaggedUnion({
  Unlinked: { source: PullRequestLinkSource },
  NotLinked: { message: Schema.String },
})
export type UnlinkThreadPullRequestOutput = typeof UnlinkThreadPullRequestOutput.Type

export const prCockpitThreadsUnlinkPullRequest = defineOperation({
  id: 'prCockpit.threads.unlinkPullRequest',
  kind: 'mutation',
  description:
    'Unlinks a pull request from a NOTREcode thread in PR Cockpit: deletes a link made by hand, dismisses one found from the thread’s branch so it is not found again. Runs only when the user asked.',
  input: UnlinkThreadPullRequestInput,
  output: UnlinkThreadPullRequestOutput,
  error: PrCockpitThreadLinksUnavailable,
})

/** One thread's badge, in a snapshot. */
export const ThreadBadgeEntry = Schema.Struct({ threadId: ThreadId, badge: ThreadPullRequestBadge })

/**
 * The badge feed: a snapshot of every thread with live links, then one change per thread whose links or their facts
 * changed (`badge: null` once it has none). Applied in order, it is every thread's badge.
 */
export const ThreadPullRequestBadgesEvent = Schema.TaggedUnion({
  Snapshot: { badges: Schema.Array(ThreadBadgeEntry) },
  Changed: { threadId: ThreadId, badge: Schema.NullOr(ThreadPullRequestBadge) },
})
export type ThreadPullRequestBadgesEvent = typeof ThreadPullRequestBadgesEvent.Type

export const prCockpitThreadsPullRequestBadges = defineOperation({
  id: 'prCockpit.threads.pullRequestBadges',
  kind: 'subscription',
  description:
    'Follow every NOTREcode thread’s linked pull request badge for PR Cockpit’s row badges, thread header and thread panel: a snapshot (thread → current pull request, aggregate state, checks, other open ones), then a change per thread. One stream for every row: its input is always `{}`. While anyone follows it, PR Cockpit keeps linked pull requests fresh and finds pull requests from thread branches. Read-only.',
  input: Schema.Struct({}),
  output: ThreadPullRequestBadgesEvent,
  error: PrCockpitThreadLinksUnavailable,
  onGenerationChange: 'restart',
})
