import { Option, Schema } from 'effect'
import { RepositoryRef } from '../../domain/forge-repository.ts'

/** `git@host:owner/name.git`: scp-like SSH syntax, which has no scheme. */
const SCP_LIKE_REMOTE = /^(?:[^@/\s]+@)?(?<host>[^:/\s]+):(?<path>[^/\s].*)$/u

const NETWORK_SCHEMES = new Set(['http:', 'https:', 'ssh:', 'git:', 'git+ssh:', 'ssh+git:'])

const decodeRepositoryRef = Schema.decodeUnknownOption(RepositoryRef)

/** `owner/…/name(.git)` into its owner (nested groups kept) and name. */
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

/**
 * Reads the repository a git remote URL points at: HTTPS, `ssh://`, `git://` and scp-like `git@host:owner/name.git`.
 * The host is lower-cased and loses any credentials and port. A local path or `file://` remote names no forge: none.
 */
export const parseGitRemoteUrl = (url: string): Option.Option<RepositoryRef> => {
  const trimmed = url.trim()
  if (URL.canParse(trimmed)) {
    const parsed = new URL(trimmed)
    return NETWORK_SCHEMES.has(parsed.protocol) && parsed.hostname !== '' ? repositoryFromPath(parsed.hostname, parsed.pathname) : Option.none()
  }
  const scpLike = SCP_LIKE_REMOTE.exec(trimmed)?.groups
  return scpLike?.host === undefined || scpLike.path === undefined ? Option.none() : repositoryFromPath(scpLike.host, scpLike.path)
}
