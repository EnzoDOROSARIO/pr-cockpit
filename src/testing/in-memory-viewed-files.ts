import type { PullRequestFileViewedResult, PullRequestFileViewedWrite, PullRequestViewedFiles, ViewedFileState } from '../domain/pull-request-viewed-files.ts'

export interface InMemoryViewedFiles {
  readonly states: Readonly<Record<string, ViewedFileState>>
  readonly truncated: boolean
}

export const noInMemoryViewedFiles: InMemoryViewedFiles = { states: {}, truncated: false }

export interface InMemoryViewedFilesWriteContext {
  readonly headSha: string
  readonly refusal: string | null
}

export interface InMemoryViewedFilesWriteOutcome {
  readonly files: InMemoryViewedFiles
  readonly result: PullRequestFileViewedResult
}

export const readInMemoryViewedFiles = (files: InMemoryViewedFiles, headSha: string): PullRequestViewedFiles => ({
  headSha,
  states: files.states,
  truncated: files.truncated,
})

export const applyInMemoryFileViewedWrite = (
  files: InMemoryViewedFiles,
  write: PullRequestFileViewedWrite,
  { headSha, refusal }: InMemoryViewedFilesWriteContext,
): InMemoryViewedFilesWriteOutcome => {
  if (refusal !== null) {
    return { files, result: { _tag: 'NotPermitted', message: refusal } }
  }
  if (write.viewed) {
    if (headSha !== write.expectedHeadSha) {
      return { files, result: { _tag: 'HeadMoved', headSha } }
    }
    return { files: { ...files, states: { ...files.states, [write.path]: 'viewed' } }, result: { _tag: 'Done' } }
  }
  const states = Object.fromEntries(Object.entries(files.states).filter(([path]) => path !== write.path))
  return { files: { ...files, states }, result: { _tag: 'Done' } }
}
