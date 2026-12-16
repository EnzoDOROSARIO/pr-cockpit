import { describe, expect, it } from '@effect/vitest'
import { Option } from 'effect'
import { parseGitRemoteUrl, sshHostOfGitRemote } from './git-remote-url.ts'

const parsed = (url: string) => Option.getOrNull(parseGitRemoteUrl(url))

const sshHost = (url: string) => Option.getOrNull(sshHostOfGitRemote(url))

describe('parseGitRemoteUrl', () => {
  it('reads HTTPS remotes, with or without .git and a trailing slash', () => {
    expect(parsed('https://github.com/octo-org/octo-repo.git')).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
    expect(parsed('https://github.com/octo-org/octo-repo/')).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
  })

  it('drops credentials and a port from the host, and lower-cases it', () => {
    expect(parsed('https://user:secret@GitHub.com:443/Octo-Org/Octo-Repo.git')).toEqual({ host: 'github.com', owner: 'Octo-Org', name: 'Octo-Repo' })
  })

  it('reads scp-like SSH remotes', () => {
    expect(parsed('git@github.com:octo-org/octo-repo.git')).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
  })

  it('reads ssh:// and git:// remotes', () => {
    expect(parsed('ssh://git@gitlab.example.com:2222/team/project.git')).toEqual({ host: 'gitlab.example.com', owner: 'team', name: 'project' })
    expect(parsed('git://github.com/octo-org/octo-repo')).toEqual({ host: 'github.com', owner: 'octo-org', name: 'octo-repo' })
  })

  it('keeps nested groups in the owner', () => {
    expect(parsed('https://gitlab.com/group/subgroup/project.git')).toEqual({ host: 'gitlab.com', owner: 'group/subgroup', name: 'project' })
  })

  it('reads nothing from a local path or a URL without owner and name', () => {
    expect(parsed('/srv/git/project.git')).toBeNull()
    expect(parsed('file:///srv/git/project.git')).toBeNull()
    expect(parsed('https://github.com/octo-repo')).toBeNull()
    expect(parsed('')).toBeNull()
  })
})

describe('sshHostOfGitRemote', () => {
  it('reads the host of scp-like and ssh:// remotes as written, aliases included', () => {
    expect(sshHost('git@github-work:octo-org/octo-repo.git')).toBe('github-work')
    expect(sshHost('ssh://git@github-work:2222/octo-org/octo-repo.git')).toBe('github-work')
    expect(sshHost('git+ssh://git@github.com/octo-org/octo-repo.git')).toBe('github.com')
  })

  it('reads nothing from a remote that does not go through ssh', () => {
    expect(sshHost('https://github.com/octo-org/octo-repo.git')).toBeNull()
    expect(sshHost('git://github.com/octo-org/octo-repo')).toBeNull()
    expect(sshHost('/srv/git/project.git')).toBeNull()
  })

  it('reads nothing from a host that ssh would take for an option', () => {
    expect(sshHost('-oProxyCommand=touch:octo-org/octo-repo.git')).toBeNull()
  })
})
