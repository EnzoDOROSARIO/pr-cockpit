import { Option, Schema } from 'effect'
import { RepositoryRef } from '../../domain/forge-repository.ts'

/** `git@host:owner/name.git`: scp-like SSH syntax, which has no scheme. */
const SCP_LIKE_REMOTE = /^(?:[^@/\s]+@)?(?<host>[^:/\s]+):(?<path>[^/\s].*)$/u

const NETWORK_SCHEMES = new Set(['http:', 'https:', 'ssh:', 'git:', 'git+ssh:', 'ssh+git:'])

const SSH_SCHEMES = new Set(['ssh:', 'git+ssh:', 'ssh+git:'])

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

export const parseGitRemoteUrl = (url: string): Option.Option<RepositoryRef> => {
  const trimmed = url.trim()
  if (URL.canParse(trimmed)) {
    const parsed = new URL(trimmed)
    return NETWORK_SCHEMES.has(parsed.protocol) && parsed.hostname !== '' ? repositoryFromPath(parsed.hostname, parsed.pathname) : Option.none()
  }
  const scpLike = SCP_LIKE_REMOTE.exec(trimmed)?.groups
  return scpLike?.host === undefined || scpLike.path === undefined ? Option.none() : repositoryFromPath(scpLike.host, scpLike.path)
}

const hostOfSshUrl = (url: URL): string | undefined => (SSH_SCHEMES.has(url.protocol) ? url.hostname : undefined)

/** The host an SSH remote connects to as written, which may be a `~/.ssh/config` alias rather than the forge's host name. */
export const sshHostOfGitRemote = (url: string): Option.Option<string> => {
  const trimmed = url.trim()
  const host = URL.canParse(trimmed) ? hostOfSshUrl(new URL(trimmed)) : SCP_LIKE_REMOTE.exec(trimmed)?.groups?.host
  // A host starting with `-` would reach `ssh` as an option: git refuses such hosts too.
  return host === undefined || host === '' || host.startsWith('-') ? Option.none() : Option.some(host)
}
