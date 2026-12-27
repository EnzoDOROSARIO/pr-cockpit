import { describe, expect, it } from '@effect/vitest'
import { PullRequestAction } from '../../domain/pull-request-action.ts'
import { makePullRequestDetail, makePullRequestTarget } from '../../testing/pull-request-fixtures.ts'
import {
  deleteBranchActionOfDialog,
  deleteBranchDialogClosesOnRefresh,
  deleteBranchHeadRepositoryOf,
  openedDeleteBranchDialog,
} from './delete-branch-dialog.ts'

const target = makePullRequestTarget(7)
const head = 'df52a2691ec8df8e545c0762920b09795c74d3d2'

const detailOf = (overrides: Parameters<typeof makePullRequestDetail>[0] = {}) =>
  makePullRequestDetail({
    number: 7,
    headBranch: 'feat/cleanup',
    headRepository: 'grace/octo-repo',
    headSha: head,
    state: 'merged',
    mergedAt: '2026-12-24T15:00:00Z',
    headBranchExists: true,
    ...overrides,
  })

describe('the delete branch dialog state', () => {
  it('pins the pull request, branch, head repository and head commit when the window opens', () => {
    const dialog = openedDeleteBranchDialog(detailOf(), target)
    expect(dialog).toEqual({
      pullRequest: target,
      branch: 'feat/cleanup',
      headRepository: 'grace/octo-repo',
      headSha: head,
    })
    expect(dialog === null ? null : deleteBranchActionOfDialog(dialog)).toEqual(PullRequestAction.cases['delete-branch'].make({ expectedHeadSha: head }))
  })

  it('falls back to the repository for the head repository name when GitHub reports none', () => {
    expect(deleteBranchHeadRepositoryOf(detailOf({ headRepository: null }))).toBe('octo-org/octo-repo')
  })

  it.each([
    { what: 'the pull request is open again', overrides: { state: 'open' as const } },
    { what: 'the head branch is gone', overrides: { headBranchExists: false } },
    { what: 'the branch name is empty', overrides: { headBranch: '' } },
    { what: 'the head commit is empty', overrides: { headSha: '' } },
  ])('does not open when $what', ({ overrides }) => {
    expect(openedDeleteBranchDialog(detailOf(overrides), target)).toBeNull()
  })

  it('closes on a refresh only when the branch is gone or the pull request is open again', () => {
    expect(deleteBranchDialogClosesOnRefresh(detailOf())).toBe(false)
    expect(deleteBranchDialogClosesOnRefresh(detailOf({ state: 'closed' }))).toBe(false)
    expect(deleteBranchDialogClosesOnRefresh(detailOf({ headBranchExists: false }))).toBe(true)
    expect(deleteBranchDialogClosesOnRefresh(detailOf({ state: 'open' }))).toBe(true)
  })
})
