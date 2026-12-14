import { Schema } from 'effect'
import { ForgeHost } from './forge-repository.ts'

/** Why a forge cannot be reached as the viewer: its CLI is not installed, or nobody is signed in to it. */
export const ForgeSignInReason = Schema.Literals(['cli-missing', 'signed-out'])
export type ForgeSignInReason = typeof ForgeSignInReason.Type

/** A forge the viewer must sign in to (or install the CLI of) before it answers, and what to run (`hint`). */
export const ForgeSignIn = Schema.Struct({
  host: ForgeHost,
  forgeName: Schema.String,
  reason: ForgeSignInReason,
  message: Schema.String,
  /** What to run, such as "Run `gh auth login --hostname github.com`." */
  hint: Schema.String,
})
export type ForgeSignIn = typeof ForgeSignIn.Type
