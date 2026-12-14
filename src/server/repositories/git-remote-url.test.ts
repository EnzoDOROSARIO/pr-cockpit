import { describe, expect, it } from '@effect/vitest'
import { Option } from 'effect'
import { parseGitRemoteUrl } from './git-remote-url.ts'

const parsed = (url: string) => Option.getOrNull(parseGitRemoteUrl(url))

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
