import { Schema } from 'effect'

/**
 * Forge-neutral repository identity, shared by the server and the views. Like every module under plugin/domain/, it
 * imports from `effect` only what the NOTREcode page lends a prebuilt island (`Schema`, `Option`, `Effect`…; see
 * `LENT` in scripts/build-ui.ts), so a view can import it.
 */

/** The host name a forge answers on, lower-case (`github.com`): it picks the forge strategy that serves a repository. */
export const ForgeHost = Schema.String.check(Schema.isNonEmpty(), Schema.isLowercased(), Schema.isTrimmed()).pipe(Schema.brand('ForgeHost'))
export type ForgeHost = typeof ForgeHost.Type

/** One repository on a forge: `github.com` + `octo-org` + `octo-repo`. */
export const RepositoryRef = Schema.Struct({
  host: ForgeHost,
  owner: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
})
export type RepositoryRef = typeof RepositoryRef.Type

/** `owner/name`, how a forge and a person write a repository on one host. */
export const repositorySlug = (repository: RepositoryRef): string => `${repository.owner}/${repository.name}`

/** `host/owner/name`, case-folded: equal for two references to one repository, whatever case a remote URL used. */
export const repositoryKey = (repository: RepositoryRef): string => `${repository.host}/${repository.owner}/${repository.name}`.toLowerCase()

/**
 * Why a project's repository could not be read from its git `origin` remote: the folder is not a git repository, it has
 * no `origin`, the remote names no forge repository (a local path), git is not installed, or git failed otherwise.
 */
export const RepositoryUnreadableReason = Schema.Literals(['not-a-repository', 'no-origin', 'unrecognized-remote', 'git-unavailable', 'git-failed'])
export type RepositoryUnreadableReason = typeof RepositoryUnreadableReason.Type

/** A NOTREcode project (a folder threads run in), as the list names the projects a repository belongs to. */
export const ProjectRef = Schema.Struct({
  /** Absolute path of the project folder on the machine that runs NOTREcode. */
  path: Schema.String,
  /** The folder's own name, what NOTREcode heads the project with. */
  name: Schema.String,
})
export type ProjectRef = typeof ProjectRef.Type
