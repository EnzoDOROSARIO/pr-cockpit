import { defineOperation } from '@notrecode/kernel/operation'
import { Schema } from 'effect'
import { ForgeCapabilities } from '../domain/forge-capabilities.ts'
import { ForgeHost } from '../domain/forge-repository.ts'
import { ForgeSignInReason } from '../domain/forge-sign-in.ts'

/** Who the viewer is on a forge: signed in as `login`, needing a sign-in (with what to run), or unknown because the forge failed. */
export const ForgeViewerStatus = Schema.TaggedUnion({
  SignedIn: { login: Schema.String },
  SignInRequired: { reason: ForgeSignInReason, message: Schema.String, hint: Schema.String },
  Unavailable: { message: Schema.String },
})
export type ForgeViewerStatus = typeof ForgeViewerStatus.Type

/** A forge PR Cockpit can read: its host, its name, what it supports (views gate their controls on it) and the viewer. */
export const ForgeSummary = Schema.Struct({
  host: ForgeHost,
  forgeName: Schema.String,
  capabilities: ForgeCapabilities,
  viewer: ForgeViewerStatus,
})
export type ForgeSummary = typeof ForgeSummary.Type

export const prCockpitForgesList = defineOperation({
  id: 'prCockpit.forges.list',
  kind: 'query',
  description:
    'The forges PR Cockpit reads pull requests from (GitHub on github.com): for each, the actions and merge methods it supports and who the viewer is signed in as, or what to run to sign in. Read-only.',
  input: Schema.Struct({}),
  output: Schema.Struct({ forges: Schema.Array(ForgeSummary) }),
})
