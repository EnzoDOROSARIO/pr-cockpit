import { Schema } from 'effect'
import { PullRequestCommitFiles, PullRequestCommits } from '../../domain/pull-request-commits.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { samePullRequestTarget } from '../../domain/pull-request-target.ts'
import type { PullRequestTarget } from '../../domain/pull-request-target.ts'
import { commitsOfShownDiff } from '../../domain/shown-diff.ts'
import type { ShownDiff } from '../../domain/shown-diff.ts'
import { PullRequestFileTones } from '../pull-request-detail/pull-request-file-tones.ts'
import { readFailureMessage } from '../queries/read-failure-message.ts'
import type { CommitsMessage } from './commits-message.ts'

export const ChosenCommit = Schema.TaggedUnion({
  AllChanges: {},
  Loading: { sha: Schema.String, headline: Schema.String },
  Found: {
    files: PullRequestCommitFiles,
    headline: Schema.String,
    folds: Schema.Record(Schema.String, Schema.Boolean),
    tones: PullRequestFileTones,
  },
  Failed: { sha: Schema.String, headline: Schema.String, problem: Schema.String },
})
export type ChosenCommit = typeof ChosenCommit.Type

export const CommitListState = Schema.TaggedUnion({
  Unread: {},
  Reading: { previous: Schema.NullOr(PullRequestCommits) },
  Found: { commits: PullRequestCommits },
  Failed: { message: Schema.String, previous: Schema.NullOr(PullRequestCommits) },
})
export type CommitListState = typeof CommitListState.Type

export const PullRequestCommitsState = Schema.Struct({
  dialogOpen: Schema.Boolean,
  list: CommitListState,
  chosen: ChosenCommit,
  notice: Schema.NullOr(Schema.String),
  chooserFocusSha: Schema.NullOr(Schema.String),
})
export type PullRequestCommitsState = typeof PullRequestCommitsState.Type

export const initialCommitsState: PullRequestCommitsState = {
  dialogOpen: false,
  list: { _tag: 'Unread' },
  chosen: { _tag: 'AllChanges' },
  notice: null,
  chooserFocusSha: null,
}

export type CommitsEffect =
  | { readonly _tag: 'ReadCommits' }
  | { readonly _tag: 'ReadCommitFiles'; readonly sha: string }
  | { readonly _tag: 'HighlightCommitFiles'; readonly sha: string; readonly files: ReadonlyArray<PullRequestFile> }

export interface CommitsTransition {
  readonly state: PullRequestCommitsState
  readonly effects: ReadonlyArray<CommitsEffect>
}

export const shownDiffOf = (chosen: ChosenCommit, allChangesHeadSha: string | null): ShownDiff => {
  switch (chosen._tag) {
    case 'AllChanges':
      return { _tag: 'AllChanges', headSha: allChangesHeadSha }
    case 'Loading':
    case 'Failed':
      return { _tag: 'OneCommit', sha: chosen.sha, parentSha: null }
    case 'Found':
      return { _tag: 'OneCommit', sha: chosen.files.sha, parentSha: chosen.files.parentSha }
  }
}

export const chosenCommitShaOf = (chosen: ChosenCommit): string | null => {
  const shown = shownDiffOf(chosen, null)
  return shown._tag === 'AllChanges' ? null : commitsOfShownDiff(shown).newSide
}

export const commitShortOfShownDiff = (shown: ShownDiff): string | null => {
  const { newSide } = commitsOfShownDiff(shown)
  return newSide === null ? null : newSide.slice(0, 7)
}

export const oneCommitCoverageTextOf = (shown: ShownDiff): string | null => {
  if (shown._tag !== 'OneCommit') {
    return null
  }
  const { newSide } = commitsOfShownDiff(shown)
  return newSide === null ? null : `It covers all the changes of the pull request, not only commit ${newSide.slice(0, 7)}.`
}

export const latestCommitsOf = (list: CommitListState): PullRequestCommits | null => {
  switch (list._tag) {
    case 'Unread':
      return null
    case 'Reading':
      return list.previous
    case 'Found':
      return list.commits
    case 'Failed':
      return list.previous
  }
}

const headlineOfCommit = (list: CommitListState, sha: string): string => latestCommitsOf(list)?.commits.find(commit => commit.sha === sha)?.message ?? ''

export const startCommitsListRead = (state: PullRequestCommitsState, force = false): PullRequestCommitsState => {
  if (!force && state.list._tag === 'Reading') {
    return state
  }
  return { ...state, list: { _tag: 'Reading', previous: latestCommitsOf(state.list) } }
}

export const beginCommitFilesRead = (state: PullRequestCommitsState, sha: string): PullRequestCommitsState => {
  const headline =
    chosenCommitShaOf(state.chosen) === sha ? (state.chosen._tag === 'AllChanges' ? '' : state.chosen.headline) : headlineOfCommit(state.list, sha)
  return { ...state, notice: null, chosen: { _tag: 'Loading', sha, headline } }
}

export const closeCommitsChooser = (state: PullRequestCommitsState): PullRequestCommitsState =>
  state.dialogOpen ? { ...state, dialogOpen: false, chooserFocusSha: null } : state

export const showAllChanges = (state: PullRequestCommitsState): PullRequestCommitsState => {
  if (state.chosen._tag === 'AllChanges' && !state.dialogOpen && state.notice === null && state.chooserFocusSha === null) {
    return state
  }
  return { ...state, dialogOpen: false, chosen: { _tag: 'AllChanges' }, notice: null, chooserFocusSha: null }
}

const unchanged = (state: PullRequestCommitsState): CommitsTransition => ({ state, effects: [] })

export const commitsTransition = (state: PullRequestCommitsState, message: CommitsMessage, target: PullRequestTarget | null): CommitsTransition => {
  switch (message._tag) {
    case 'OpenedChooser': {
      if (state.dialogOpen) {
        return unchanged(state)
      }
      const previous = latestCommitsOf(state.list)
      const chosenSha = chosenCommitShaOf(state.chosen)
      const focusSha = chosenSha !== null && previous?.commits.some(commit => commit.sha === chosenSha) === true ? chosenSha : null
      return {
        state: { ...startCommitsListRead(state, true), dialogOpen: true, notice: null, chooserFocusSha: focusSha },
        effects: [{ _tag: 'ReadCommits' }],
      }
    }
    case 'CancelledChooser': {
      const closed = closeCommitsChooser(state)
      return closed === state ? unchanged(state) : { state: closed, effects: [] }
    }
    case 'RetriedList':
      if (!state.dialogOpen || state.list._tag !== 'Failed') {
        return unchanged(state)
      }
      return { state: startCommitsListRead(state, true), effects: [{ _tag: 'ReadCommits' }] }
    case 'PickedAllChanges': {
      const next = showAllChanges(state)
      return next === state ? unchanged(state) : { state: next, effects: [] }
    }
    case 'PickedCommit': {
      const current = state.chosen
      if (current._tag !== 'AllChanges' && chosenCommitShaOf(current) === message.sha && (current._tag === 'Found' || current._tag === 'Loading')) {
        if (!state.dialogOpen && state.notice === null && state.chooserFocusSha === null) {
          return unchanged(state)
        }
        return { state: { ...state, dialogOpen: false, notice: null, chooserFocusSha: null }, effects: [] }
      }
      return {
        state: beginCommitFilesRead({ ...state, dialogOpen: false, chooserFocusSha: null }, message.sha),
        effects: [{ _tag: 'ReadCommitFiles', sha: message.sha }],
      }
    }
    case 'RetriedCommit': {
      const chosen = state.chosen
      if (chosen._tag !== 'Failed') {
        return unchanged(state)
      }
      return {
        state: { ...state, notice: null, chosen: { _tag: 'Loading', sha: chosen.sha, headline: chosen.headline } },
        effects: [{ _tag: 'ReadCommitFiles', sha: chosen.sha }],
      }
    }
    case 'ToggledCommitFile': {
      const chosen = state.chosen
      if (chosen._tag !== 'Found') {
        return unchanged(state)
      }
      return {
        state: { ...state, chosen: { ...chosen, folds: { ...chosen.folds, [message.path]: message.open } } },
        effects: [],
      }
    }
    case 'ToggledAllCommitFiles': {
      const chosen = state.chosen
      if (chosen._tag !== 'Found') {
        return unchanged(state)
      }
      const paths = message.paths ?? chosen.files.files.map(file => file.path)
      if (paths.length === 0) {
        return unchanged(state)
      }
      return {
        state: {
          ...state,
          chosen: {
            ...chosen,
            folds: { ...chosen.folds, ...Object.fromEntries(paths.map(path => [path, message.open])) },
          },
        },
        effects: [],
      }
    }
    case 'LoadedCommits':
    case 'FailedReadCommits': {
      if (target === null || !samePullRequestTarget(target, message.pullRequest) || state.list._tag !== 'Reading') {
        return unchanged(state)
      }
      if (message._tag === 'FailedReadCommits') {
        return {
          state: { ...state, list: { _tag: 'Failed', message: message.message, previous: latestCommitsOf(state.list) } },
          effects: [],
        }
      }
      if (message.output._tag !== 'Found') {
        return {
          state: {
            ...state,
            list: { _tag: 'Failed', message: readFailureMessage(message.output), previous: latestCommitsOf(state.list) },
          },
          effects: [],
        }
      }
      const commits = message.output.commits
      const list: CommitListState = { _tag: 'Found', commits }
      const shown = shownDiffOf(state.chosen, null)
      const chosenSha = shown._tag === 'AllChanges' ? null : commitsOfShownDiff(shown).newSide
      if (chosenSha !== null && !commits.truncated && !commits.commits.some(commit => commit.sha === chosenSha)) {
        return {
          state: {
            ...state,
            list,
            chosen: { _tag: 'AllChanges' },
            notice: `Commit ${chosenSha.slice(0, 7)} is no longer part of this pull request: all changes are shown.`,
            chooserFocusSha: null,
          },
          effects: [],
        }
      }
      return { state: { ...state, list }, effects: [] }
    }
    case 'LoadedCommitFiles':
    case 'FailedReadCommitFiles': {
      if (target === null || !samePullRequestTarget(target, message.pullRequest) || state.chosen._tag !== 'Loading' || state.chosen.sha !== message.sha) {
        return unchanged(state)
      }
      const { sha, headline } = state.chosen
      if (message._tag === 'FailedReadCommitFiles') {
        return {
          state: { ...state, notice: null, chosen: { _tag: 'Failed', sha, headline, problem: message.message } },
          effects: [],
        }
      }
      if (message.output._tag === 'CommitNotFound') {
        return {
          state: {
            ...state,
            notice: `Commit ${sha.slice(0, 7)} could not be found any more: all changes are shown.`,
            chosen: { _tag: 'AllChanges' },
            chooserFocusSha: null,
          },
          effects: [],
        }
      }
      if (message.output._tag !== 'Found') {
        return {
          state: {
            ...state,
            notice: null,
            chosen: { _tag: 'Failed', sha, headline, problem: readFailureMessage(message.output) },
          },
          effects: [],
        }
      }
      const files = message.output.commitFiles
      if (files.sha !== sha) {
        return {
          state: {
            ...state,
            notice: null,
            chosen: {
              _tag: 'Failed',
              sha,
              headline,
              problem: `The answer did not name commit ${sha.slice(0, 7)}.`,
            },
          },
          effects: [],
        }
      }
      return {
        state: {
          ...state,
          notice: null,
          chosen: { _tag: 'Found', files, headline, folds: {}, tones: {} },
        },
        effects: [{ _tag: 'HighlightCommitFiles', sha, files: files.files }],
      }
    }
    case 'LoadedMoreCommitFiles':
    case 'FailedReadMoreCommitFiles':
      return unchanged(state)
    case 'HighlightedCommitFiles': {
      const chosen = state.chosen
      if (chosen._tag !== 'Found' || chosen.files.sha !== message.sha) {
        return unchanged(state)
      }
      return { state: { ...state, chosen: { ...chosen, tones: message.tones } }, effects: [] }
    }
  }
}
