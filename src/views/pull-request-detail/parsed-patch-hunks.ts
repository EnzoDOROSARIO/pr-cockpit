import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { parseUnifiedPatch } from '../../domain/unified-patch.ts'
import type { PatchHunk } from '../../domain/unified-patch.ts'

const parsedPatches = new WeakMap<object, ReadonlyArray<PatchHunk>>()

export const parsedHunksOf = (file: Pick<PullRequestFile, 'path' | 'patch'>, patch: string): ReadonlyArray<PatchHunk> => {
  const held = parsedPatches.get(file)
  if (held !== undefined) {
    return held
  }
  const hunks = parseUnifiedPatch(patch)
  parsedPatches.set(file, hunks)
  return hunks
}
