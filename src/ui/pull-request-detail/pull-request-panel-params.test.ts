import { describe, expect, it } from '@effect/vitest'
import { Option } from 'effect'
import { makePullRequestTarget } from '../../../plugin/testing/pull-request-fixtures.ts'
import { readPullRequestPanelParams, writePullRequestPanelParams } from './pull-request-panel-params.ts'

describe('Pull request panel params', () => {
  it('writes a pull request as its instance key and its three parts, all text, and reads it back', () => {
    const target = makePullRequestTarget(7)
    const params = writePullRequestPanelParams(target)

    expect(params).toEqual({ pullRequest: 'github.com/octo-org/octo-repo#7', host: 'github.com', repository: 'octo-org/octo-repo', number: '7' })
    expect(readPullRequestPanelParams(params)).toEqual(Option.some(target))
  })

  it('reads nothing from params that do not name one pull request', () => {
    expect(readPullRequestPanelParams({})).toEqual(Option.none())
    expect(readPullRequestPanelParams({ host: 'github.com', repository: 'octo-org/octo-repo', number: 'seven' })).toEqual(Option.none())
    expect(readPullRequestPanelParams({ host: 'github.com', repository: 'octo-repo', number: '7' })).toEqual(Option.none())
    expect(readPullRequestPanelParams({ host: 'github.com', repository: 'octo-org/octo-repo', number: '0' })).toEqual(Option.none())
  })
})
