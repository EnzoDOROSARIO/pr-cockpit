import { Option, Schema } from 'effect'
import { RepositoryRef } from '../../domain/forge-repository.ts'

/** `git@host:owner/name.git`: scp-like SSH syntax, which has no scheme. */
const SCP_LIKE_REMOTE = /^(?:(?<user>[^@/\s]+)@)?(?<host>[^:/\s]+):(?<path>[^/\s].*)$/u

const SSH_SCHEMES = new Set(['ssh:', 'git+ssh:', 'ssh+git:'])
const NETWORK_SCHEMES = new Set(['http:', 'https:', 'git:', ...SSH_SCHEMES])

const decodeRepositoryRef = Schema.decodeUnknownOption(RepositoryRef)

const repositoryFromPath = (host: string, path: string): Option.Option<RepositoryRef> => {
  const segments = path
    .replace(/\.git\/?$/u, '')
    .split('/')
    .filter(segment => segment !== '')
  const name = segments.at(-1)
  if (name === undefined || segments.length < 2) {
    return Option.none()
  }
  return decodeRepositoryRef({ host: host.toLowerCase(), owner: segments.slice(0, -1).join('/'), name })
}

interface RemoteLocation {
  readonly host: string
  readonly path: string
  /** What `ssh` is asked to reach (`git@github-work`); null when the remote does not go through SSH, or when `ssh` would read it as an option. */
  readonly sshDestination: string | null
}

/** None for a user or host starting with `-`, which `ssh` would read as an option: git refuses such remotes too. */
const sshDestinationOf = (user: string | undefined, host: string): string | null => {
  if (host.startsWith('-') || user?.startsWith('-') === true) {
    return null
  }
  return user === undefined || user === '' ? host : `${user}@${host}`
}

const remoteLocationOf = (url: string): Option.Option<RemoteLocation> => {
  const trimmed = url.trim()
  // As git tells them apart: without `://`, `github-work:owner/name` names a host, though it parses as a URL of that scheme.
  if (trimmed.includes('://')) {
    if (!URL.canParse(trimmed)) {
      return Option.none()
    }
    const { protocol, username, hostname, pathname } = new URL(trimmed)
    return NETWORK_SCHEMES.has(protocol) && hostname !== ''
      ? Option.some({ host: hostname, path: pathname, sshDestination: SSH_SCHEMES.has(protocol) ? sshDestinationOf(username, hostname) : null })
      : Option.none()
  }
  const scpLike = SCP_LIKE_REMOTE.exec(trimmed)?.groups
  return scpLike?.host === undefined || scpLike.path === undefined
    ? Option.none()
    : Option.some({ host: scpLike.host, path: scpLike.path, sshDestination: sshDestinationOf(scpLike.user, scpLike.host) })
}

export const parseGitRemoteUrl = (url: string): Option.Option<RepositoryRef> =>
  Option.flatMap(remoteLocationOf(url), ({ host, path }) => repositoryFromPath(host, path))

/**
 * The `user@host` an SSH remote names, in the remote's own case: `ssh` matches the `Host` aliases of its configuration
 * case-sensitively, and a `Match user` block by the user.
 */
export const sshDestinationOfRemoteUrl = (url: string): Option.Option<string> =>
  Option.flatMap(remoteLocationOf(url), location => Option.fromNullishOr(location.sshDestination))
