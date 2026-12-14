import { Schema } from 'effect'
import { ForgeHost } from '../domain/forge-repository.ts'
import { ForgeSignIn } from '../domain/forge-sign-in.ts'

/**
 * Why one pull request could not be read, as the detail and checks operations both answer it (each beside its own
 * `Found`): a sign-in the forge needs, no such pull request, a host no forge serves, or a forge that failed. A view shows
 * the sign-in state, a not-found state, or a failure with Retry.
 */
export const pullRequestReadFailures = {
  /** The forge needs the viewer to sign in (or to install its CLI): what to run is in `hint`. */
  SignInRequired: ForgeSignIn.fields,
  /** The forge shows no such pull request to the viewer. */
  NotFound: { message: Schema.String },
  /** No forge strategy serves the host. */
  UnsupportedHost: { host: ForgeHost, message: Schema.String },
  /** The forge did not answer usefully. */
  ForgeRequestFailed: { host: ForgeHost, forgeName: Schema.String, message: Schema.String },
} as const
