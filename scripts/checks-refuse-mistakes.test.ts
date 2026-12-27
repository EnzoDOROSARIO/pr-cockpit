import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@effect/vitest'
import { Schema } from 'effect'

const root = fileURLToPath(new URL('..', import.meta.url))
const bin = join(root, 'node_modules', '.bin')
const PackageJson = Schema.Struct({
  scripts: Schema.Struct({ lint: Schema.String, typecheck: Schema.String }),
})
const { scripts } = Schema.decodeUnknownSync(PackageJson)(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')))
const LintOutput = Schema.Struct({
  diagnostics: Schema.optional(Schema.Array(Schema.Struct({ code: Schema.optional(Schema.String), severity: Schema.optional(Schema.String) }))),
})
const env = { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` }
const tokens = (script: string): ReadonlyArray<string> => script.split(/\s+/u).filter(token => token !== '')
const run = (script: string, args: ReadonlyArray<string>, cwd: string) => {
  const [command = '', ...scriptArgs] = tokens(script)
  return spawnSync(command, [...scriptArgs, ...args], { cwd, env, encoding: 'utf8' })
}

describe('project checks refuse deliberate mistakes', () => {
  it('reports a tsrs type error, effecttsgo/floating-effect and a type-aware typescript rule for one scratch file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-cockpit-checks-'))
    try {
      symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir')
      writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n')
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: join(root, 'tsconfig.json'), include: ['mistake.ts'], exclude: [] }))
      const mistake = join(dir, 'mistake.ts')
      writeFileSync(
        mistake,
        "import * as Effect from 'effect/Effect'\n\nexport const wrong: number = 'not a number'\n\nPromise.resolve(1)\nEffect.log('forgotten')\n",
      )

      const typecheck = run(scripts.typecheck, ['--pretty', 'false'], dir)
      const typecheckOutput = `${typecheck.stdout}\n${typecheck.stderr}`
      expect(typecheck.status).not.toBe(0)
      expect(typecheckOutput).toMatch(/mistake\.ts\(\d+,\d+\): error TS2322:/u)

      const lint = run(scripts.lint, ['--format', 'json', mistake], root)
      expect(lint.status).not.toBe(0)
      const parsed = Schema.decodeUnknownSync(LintOutput)(JSON.parse(lint.stdout))
      const diagnostics = parsed.diagnostics ?? []
      const severityOf = (code: string) => diagnostics.find(diagnostic => diagnostic.code === code)?.severity
      expect(severityOf('effecttsgo(floating-effect)')).toBe('error')
      expect(severityOf('typescript(no-floating-promises)')).toBe('error')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
