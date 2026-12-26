import { describe, expect, it } from '@effect/vitest'
import type { ForgeCapabilities } from './forge-capabilities.ts'
import { PullRequestAction, pullRequestActionRefusal } from './pull-request-action.ts'
import type { PullRequestMergeFacts } from './pull-request-detail.ts'

const everything: ForgeCapabilities = { actions: ['merge', 'ready', 'close', 'reopen'], mergeMethods: ['merge', 'squash', 'rebase'] }
const writer: PullRequestMergeFacts = {
  status: 'clean',
  allowedMergeMethods: ['squash', 'rebase'],
  defaultMergeMethod: 'squash',
  viewerPermissions: ['merge', 'ready'],
}
const ready = PullRequestAction.cases.ready.make({})
const squash = PullRequestAction.cases.merge.make({ method: 'squash', expectedHeadSha: 'f3c2a1b0' })
const close = PullRequestAction.cases.close.make({})
const reopen = PullRequestAction.cases.reopen.make({})

const refusalOf = (action: PullRequestAction, capabilities = everything, merge = writer) =>
  pullRequestActionRefusal(action, { capabilities, merge, forgeName: 'GitHub', number: 7 })

describe('pullRequestActionRefusal', () => {
  it('lets an action run when the forge supports it and the viewer may run it', () => {
    expect(refusalOf(ready)).toBeNull()
    expect(refusalOf(squash)).toBeNull()
  })

  it('refuses an action the forge cannot run from PR Cockpit', () => {
    expect(refusalOf(squash, { actions: ['ready'], mergeMethods: ['squash'] })).toBe('GitHub cannot merge a pull request from PR Cockpit.')
    expect(refusalOf(ready, { actions: ['merge'], mergeMethods: ['squash'] })).toBe('GitHub cannot mark a pull request ready for review from PR Cockpit.')
  })

  it('refuses an action the viewer’s permissions do not allow on this pull request', () => {
    expect(refusalOf(squash, everything, { ...writer, viewerPermissions: ['ready'] })).toBe('Your GitHub permissions do not let you merge #7.')
    expect(refusalOf(ready, everything, { ...writer, viewerPermissions: [] })).toBe('Your GitHub permissions do not let you mark #7 ready for review.')
  })

  it('lets close and reopen run when the forge and viewer allow them, and refuses each otherwise', () => {
    expect(refusalOf(close, everything, { ...writer, viewerPermissions: ['close'] })).toBeNull()
    expect(refusalOf(reopen, everything, { ...writer, viewerPermissions: ['reopen'] })).toBeNull()
    expect(refusalOf(close, { actions: ['merge'], mergeMethods: ['squash'] }, { ...writer, viewerPermissions: ['close'] })).toBe(
      'GitHub cannot close a pull request from PR Cockpit.',
    )
    expect(refusalOf(reopen, { actions: ['merge'], mergeMethods: ['squash'] }, { ...writer, viewerPermissions: ['reopen'] })).toBe(
      'GitHub cannot reopen a pull request from PR Cockpit.',
    )
    expect(refusalOf(close, everything, { ...writer, viewerPermissions: ['merge'] })).toBe('Your GitHub permissions do not let you close #7.')
    expect(refusalOf(reopen, everything, { ...writer, viewerPermissions: ['merge'] })).toBe('Your GitHub permissions do not let you reopen #7.')
  })

  it('refuses a merge method the repository does not allow, or the forge does not know, naming the ones it may use', () => {
    const mergeCommit = PullRequestAction.cases.merge.make({ method: 'merge', expectedHeadSha: 'f3c2a1b0' })
    expect(refusalOf(mergeCommit)).toBe('This repository does not allow merge commits: use squash or rebase.')
    expect(refusalOf(squash, { actions: ['merge'], mergeMethods: ['rebase'] })).toBe('This repository does not allow squash merges: use rebase.')
    expect(refusalOf(squash, everything, { ...writer, allowedMergeMethods: [] })).toBe(
      'This repository does not allow squash merges: it allows no merge method.',
    )
  })
})
