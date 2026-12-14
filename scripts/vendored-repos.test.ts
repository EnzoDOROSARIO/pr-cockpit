import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@effect/vitest'
import { Schema } from 'effect'

const root = fileURLToPath(new URL('..', import.meta.url))
const git = (...args: ReadonlyArray<string>): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

const PackageJson = Schema.Struct({ devDependencies: Schema.Record(Schema.String, Schema.String) })
const devDependencies = Schema.decodeUnknownSync(PackageJson)(JSON.parse(readFileSync(`${root}package.json`, 'utf8'))).devDependencies

/** The newest `git subtree --squash` commit for `prefix`, and the upstream commit it copied (`git-subtree-split`). */
const squashOf = (prefix: string): { readonly commit: string; readonly split: string } => {
  const log = git('log', '-1', '--format=%H%n%b', `--grep=^git-subtree-dir: ${prefix}$`)
  const [commit = ''] = log.split('\n')
  const split = /git-subtree-split: ([0-9a-f]{40})/u.exec(log)?.[1]
  if (commit === '' || split === undefined) {
    throw new Error(`No git subtree squash commit for ${prefix}: this test needs the full history (not a shallow clone)`)
  }
  return { commit, split }
}

const pull = (prefix: string, url: string, ref: string) => `git subtree pull --prefix=${prefix} ${url} ${ref} --squash`

/**
 * repos/ holds `git subtree --squash` copies of the libraries package.json installs, at the same versions, as read-only
 * reference for agents. Move a copy only with its dependency: bump package.json, then pull the matching ref.
 */
describe('vendored repositories', () => {
  it('pins repos/effect to the effect version package.json installs', () => {
    const vendored = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.String }))(
      JSON.parse(readFileSync(`${root}repos/effect/packages/effect/package.json`, 'utf8')),
    ).version
    const installed = devDependencies['effect']
    expect(
      vendored,
      `repos/effect is effect@${vendored}, package.json installs ${installed}: ${pull('repos/effect', 'https://github.com/Effect-TS/effect.git', `effect@${installed}`)}`,
    ).toBe(installed)
  })

  it('pins repos/effect-ui to the @effect/ui commit package.json installs', () => {
    const installed = /@([0-9a-f]{7,40})$/u.exec(devDependencies['@effect/ui'] ?? '')?.[1] ?? ''
    const { split } = squashOf('repos/effect-ui')
    expect(
      split.startsWith(installed) && installed !== '',
      `repos/effect-ui is ${split.slice(0, 7)}, package.json installs @effect/ui@${installed}: ${pull('repos/effect-ui', 'https://github.com/Effect-TS/ui.git', installed)}`,
    ).toBe(true)
  })

  it.each(['repos/effect', 'repos/effect-ui'])('keeps %s exactly as its subtree commit wrote it: never edit it', prefix => {
    const { commit } = squashOf(prefix)
    expect(git('rev-parse', `HEAD:${prefix}`), `${prefix} differs from its squash commit ${commit.slice(0, 9)}: revert the edit`).toBe(
      git('rev-parse', `${commit}^{tree}`),
    )
    expect(git('status', '--porcelain', '--', prefix), `${prefix} has uncommitted edits: revert them`).toBe('')
  })
})
