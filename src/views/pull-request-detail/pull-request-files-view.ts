import type { View } from '@effect/ui'
import { buttonClasses } from '@notrecode/web-plugin/button-classes'
import { iconMasks } from '@notrecode/web-plugin/icons'
import { panelClasses, PanelParts } from '@notrecode/web-plugin/panel'
import { initiallyOpenPaths, missingPatchReasonOf } from '../../domain/pull-request-files.ts'
import type { PullRequestFile } from '../../domain/pull-request-files.ts'
import { isImagePath } from '../../domain/pull-request-image.ts'
import { patchBlocksOf } from '../../domain/patch-expansion.ts'
import type { ReviewAnchor } from '../../domain/pull-request-review.ts'
import { LineCounts } from '../components/pull-request-meta.ts'
import { css } from '../design/css.ts'
import { DraftsOffTheDiff, FileReviewLeftovers, fileReviewOf, hasFileReview } from '../pull-request-review/file-review-view.ts'
import type { FileReview } from '../pull-request-review/file-review-view.ts'
import { phoneTargets } from '@notrecode/web-plugin/design'
import { isTestFilePath } from '../../domain/test-file.ts'
import { DiffOptionsMenu } from './diff-options-menu.ts'
import { defaultDiffSettings } from './diff-settings-storage.ts'
import type { DiffSettings } from './diff-settings-storage.ts'
import { drawnDiffFiles, hiddenTestFilesOf, keptTestFilePathsOf, missingDraftPathsOf } from './diff-visibility.ts'
import { headerOffersLoadNewCommits, quickApprovalShowsLoadFailure } from '../pull-request-review/quick-approval.ts'
import { NewCommitsNotice } from '../pull-request-review/review-notices.ts'
import { chosenLinesInFileOf, shownCommitOf, visibleChosenLinesOf } from '../pull-request-handoff/chosen-lines-state.ts'
import type { ActivityDisplay, ReviewContext, ReviewH } from '../pull-request-review/review-context.ts'
import { commentCountLabel } from '../pull-request-review/review-thread-view.ts'
import {
  ViewedFileAside,
  ViewedFileToggle,
  ViewedFilesCount,
  ViewedFilesReadProblem,
  ViewedFilesTruncatedNote,
} from '../pull-request-viewed-files/viewed-files-view.ts'
import type { ViewedFilesHere } from '../pull-request-viewed-files/viewed-files-state.ts'
import type { ReviewThread } from '../../domain/pull-request-activity.ts'
import { ChangedImageArea } from './changed-image-view.ts'
import { changedImageEntryOf, changedImagesKeyOf } from './changed-images-state.ts'
import { PatchGapRow, PatchOpenedLines } from './patch-expansion-view.ts'
import type { PatchExpansionRequestFields } from './patch-expansion-message.ts'
import { initialPatchExpansionState, patchExpansionFileOf } from './patch-expansion-state.ts'
import type { PatchExpansionFile, PatchExpansionState } from './patch-expansion-state.ts'
import type { ChangedImagesState } from './changed-images-state.ts'
import { PullRequestDetailPanelMessage } from './pull-request-detail-panel-message.ts'
import { parsedHunksOf } from './parsed-patch-hunks.ts'
import { realRowsOf } from '../../domain/whitespace-changes.ts'
import { HunkBlock } from './whitespace-diff-view.ts'
import { hunkHoldsOutline, isWhitespaceShown, whitespaceHunksOf, whitespaceRowsOf, whitespaceShownFor } from './whitespace-hunks.ts'
import { WhitespaceOnlyRow } from './whitespace-quiet-row.ts'
import { FileHeadRef } from './diff-focus-refs.ts'
import type { FileTones, PullRequestFileTones } from './pull-request-file-tones.ts'

export interface FilesListing {
  readonly files: ReadonlyArray<PullRequestFile>
  readonly truncated: boolean
}

export type FilesDisplay =
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Found'; readonly files: FilesListing; readonly refetchFailure: string | null }
  | { readonly _tag: 'Failed'; readonly message: string }

/** What the person opened (`true`) or folded (`false`), by path; every other file is as `initiallyOpenPaths` has it. */
export type FileFolds = Readonly<Record<string, boolean>>

const styles = {
  files: css.class({ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }),
  toolbar: css.class({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 1,
    color: 'fg-muted',
    fontSize: 'sm',
  }),
  toolbarInfo: css.class({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, minWidth: 0 }),
  countAndHidden: css.class({ display: 'inline-flex', alignItems: 'baseline', flexWrap: 'wrap', minWidth: 0 }),
  toolbarActions: css.class({ display: 'flex', alignItems: 'center', gap: 1, flex: 'none', marginInlineStart: 'auto' }),
  file: css.class({
    minWidth: 0,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    overflow: 'hidden',
  }),
  fileHeading: css.class({
    margin: 0,
    display: 'flex',
    alignItems: 'center',
    gap: 0.75,
    minWidth: 0,
    backgroundColor: 'bg-muted',
    fontSize: 'sm',
    fontWeight: 'normal',
  }),
  fileHead: css.class({
    display: 'flex',
    alignItems: 'center',
    gap: 0.75,
    flex: '1 1 auto',
    minWidth: 0,
    paddingBlock: 0.75,
    paddingInline: 1,
    borderWidth: '0',
    backgroundColor: 'transparent',
    color: 'fg',
    fontSize: 'sm',
    textAlign: 'start',
    cursor: 'pointer',
    _hover: { backgroundColor: 'bg-hover' },
  }),
  filePath: css.class({ flex: '1 1 0', minWidth: 0, fontFamily: 'mono', fontSize: 'xs', overflowWrap: 'anywhere' }),
  previousPath: css.class({ color: 'fg-muted' }),
  patch: css.class({
    fontFamily: 'mono',
    fontSize: 'xs',
    lineHeight: 'code',
    '&[data-diff-dragging]': { userSelect: 'none' },
  }),
  patchContent: css.class({ minWidth: 0 }),
  patchUnwrapped: css.class({
    overflowX: 'auto',
    containerType: 'inline-size',
    '& [data-diff-content]': {
      width: 'max-content',
      minWidth: '100%',
    },
    '& [data-diff-content] > :is([data-diff-hunk-block], [data-diff-opened-lines])': {
      width: '100%',
      minWidth: 0,
    },
    '& :is([data-diff-hunk-block], [data-diff-opened-lines]) > [data-diff-line]': {
      width: '100%',
      gridTemplateColumns: '5ch 5ch 2ch minmax(max-content, 1fr)',
    },
    '& :is([data-diff-hunk-block], [data-diff-opened-lines]) > [data-diff-line] > [data-diff-text]': {
      gridColumn: '4',
      gridRow: '1',
      whiteSpace: 'pre',
      overflowWrap: 'normal',
    },
    '& :is([data-diff-hunk-block], [data-diff-opened-lines]) > [data-diff-line] > [data-diff-number-side="old"]': {
      position: 'sticky',
      left: 0,
      gridColumn: '1',
      gridRow: '1',
      zIndex: 2,
      backgroundColor: 'bg',
    },
    '& :is([data-diff-hunk-block], [data-diff-opened-lines]) > [data-diff-line] > [data-diff-number-side="new"]': {
      position: 'sticky',
      left: '5ch',
      gridColumn: '2',
      gridRow: '1',
      zIndex: 2,
      backgroundColor: 'bg',
    },
    '& :is([data-diff-hunk-block], [data-diff-opened-lines]) > [data-diff-line] > [data-diff-sign]': {
      position: 'sticky',
      left: '10ch',
      gridColumn: '3',
      gridRow: '1',
      zIndex: 2,
      backgroundColor: 'bg',
    },
    '& [data-diff-hunk-block] > [data-diff-line="added"][data-diff-row] > [data-diff-number-side], & [data-diff-hunk-block] > [data-diff-line="added"][data-diff-row] > [data-diff-sign]':
      {
        backgroundColor: 'success-subtle',
      },
    '& [data-diff-hunk-block] > [data-diff-line="removed"][data-diff-row] > [data-diff-number-side], & [data-diff-hunk-block] > [data-diff-line="removed"][data-diff-row] > [data-diff-sign]':
      {
        backgroundColor: 'danger-subtle',
      },
    '& [data-diff-hunk-block] > [data-diff-line][data-diff-row][data-diff-picking] > [data-diff-number-side="old"], & [data-diff-hunk-block] > [data-diff-line][data-diff-row][data-diff-picking] > [data-diff-number-side="new"]':
      {
        backgroundColor: 'accent-subtle',
      },
    '& [data-diff-hunk-block] > [data-diff-commented]::after': { display: 'none' },
    '& [data-diff-hunk-block] > [data-diff-commented] > [data-diff-number-side="old"]': {
      boxShadow: 'inset 3px 0 0 var(--notre-color-accent)',
    },
    '& [data-diff-hunk-block] > [data-diff-line="context"][data-diff-commented]::before, & [data-diff-hunk-block] > [data-diff-line="note"][data-diff-commented]::before':
      {
        zIndex: 4,
      },
    '& [data-diff-hunk-block] > [data-diff-line="added"][data-diff-commented]::before, & [data-diff-hunk-block] > [data-diff-line="removed"][data-diff-commented]::before':
      {
        display: 'none',
      },
    '& [data-diff-hunk-block] > [data-diff-line="added"][data-diff-commented] > [data-diff-number-side], & [data-diff-hunk-block] > [data-diff-line="removed"][data-diff-commented] > [data-diff-number-side]':
      {
        backgroundImage:
          'linear-gradient(color-mix(in srgb, var(--notre-color-accent) 10%, transparent), color-mix(in srgb, var(--notre-color-accent) 10%, transparent))',
      },
    '& [data-diff-hunk-block] > [data-diff-line] > [data-pr-line-button]:not([data-line-button-wide])': {
      position: 'sticky',
      insetBlock: 'auto',
      insetInlineStart: 0,
      gridColumn: '1 / 4',
      gridRow: '1',
      width: '12ch',
      zIndex: 3,
    },
    '& [data-diff-hunk-block] > [data-diff-line] > [data-pr-line-button][data-line-button-wide]': {
      position: 'sticky',
      insetBlock: 'auto',
      insetInlineStart: 0,
      insetInlineEnd: 'auto',
      gridColumn: '1 / -1',
      gridRow: '1',
      width: '100cqi',
      zIndex: 5,
    },
    '& [data-diff-hunk-block] > [data-diff-under-line], & [data-diff-hunk-block] > [data-pr-chosen-lines-bar], & [data-diff-hunk-block] > [data-diff-hunk], & [data-diff-content] > [data-diff-gap]':
      {
        position: 'sticky',
        left: 0,
        width: '100cqi',
        maxWidth: '100cqi',
        boxSizing: 'border-box',
        zIndex: 1,
      },
  }),
  hunkHeader: css.class({ paddingBlock: 0.25, paddingInline: 1, backgroundColor: 'accent-subtle', color: 'fg-muted', overflowWrap: 'anywhere' }),
  note: css.class({ margin: 0, paddingBlock: 1, paddingInline: 1.25, color: 'fg-muted', fontSize: 'sm' }),
  chooseHint: css.class({ margin: 0, color: 'fg-muted', fontSize: 'sm' }),
  allHidden: css.class({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 1,
    paddingBlock: 1,
    paddingInline: 1.25,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border',
    borderRadius: 'md',
    backgroundColor: 'bg-muted',
    color: 'fg-muted',
    fontSize: 'sm',
  }),
  allHiddenNote: css.class({ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }),
}

const missingPatchTexts = {
  'too-large': 'This diff is too large to show here. Open the pull request on its forge to read it.',
  'moved-unchanged': 'Moved without changes.',
  'no-text': 'No text changes to show: a binary file, an empty file or a mode change.',
} as const satisfies Record<ReturnType<typeof missingPatchReasonOf>, string>

const FilePatch = (
  h: ReviewH,
  file: PullRequestFile,
  tones: FileTones | undefined,
  commentable: boolean,
  chooseLines: boolean,
  dragActive: boolean,
  choosingLinesActive: boolean,
  wrapLines: boolean,
  hideWhitespaceChanges: boolean,
  revealedWhitespace: string,
  patchEntry: PatchExpansionFile,
  diffKey: string,
  pullRequest: ReviewContext['pullRequest'],
  shownTag: 'AllChanges' | 'OneCommit',
  shownSha: string | null,
  shownParent: string | null,
) =>
  DrawnPatch(h, {
    file,
    tones,
    commentable,
    chooseLines,
    review: null,
    context: null,
    choiceAnchor: null,
    dragActive,
    choosingLinesActive,
    wrapLines,
    hideWhitespaceChanges,
    revealedWhitespace,
    patchExpansion: {
      entry: patchEntry,
      request: {
        pullRequest,
        shownDiff: shownTag === 'AllChanges' ? { _tag: 'AllChanges', headSha: shownSha } : { _tag: 'OneCommit', sha: shownSha ?? '', parentSha: shownParent },
        path: file.path,
        diffKey,
      },
    },
  })

const DrawnPatch = (
  h: ReviewH,
  options: {
    readonly file: PullRequestFile
    readonly tones: FileTones | undefined
    readonly commentable: boolean
    readonly chooseLines: boolean
    readonly review: FileReview | null
    readonly context: ReviewContext | null
    readonly choiceAnchor: ReviewAnchor | null
    readonly dragActive?: boolean
    readonly choosingLinesActive?: boolean
    readonly wrapLines: boolean
    readonly hideWhitespaceChanges: boolean
    readonly revealedWhitespace: string
    readonly patchExpansion: {
      readonly entry: PatchExpansionFile
      readonly request: PatchExpansionRequestFields
    }
  },
) => {
  const { file, tones, commentable, chooseLines, review, context, choiceAnchor } = options
  if (file.patch === null) {
    return h.p.class(styles.note).attr('data-diff-missing', missingPatchReasonOf(file)).children(missingPatchTexts[missingPatchReasonOf(file)])
  }
  const hunks = parsedHunksOf(file, file.patch)
  const entry = options.patchExpansion.entry
  const ready = entry._tag === 'Ready' ? entry : null
  const display = patchBlocksOf({
    hunks,
    status: file.status,
    text: ready?.text ?? null,
    ...(ready === null ? null : { openings: ready.openings }),
  })
  const plain = display._tag === 'Blocks' ? display : patchBlocksOf({ hunks, status: file.status, text: null })
  const blocks = plain._tag === 'Blocks' ? plain.blocks : []
  const state = review?.context.review ?? context?.review ?? null
  const choosing = state?.choosing ?? null
  const picking = state?.choosingLines ?? null
  const dragActive = options.dragActive === true || choosing !== null
  const choosingLinesActive = options.choosingLinesActive === true || picking !== null
  const whitespaceHunks = options.hideWhitespaceChanges ? whitespaceHunksOf(file, file.patch) : []
  const fileShown = options.hideWhitespaceChanges && isWhitespaceShown(options.revealedWhitespace, null)
  const hunkStates = hunks.map((hunk, hunkIndex) => {
    const whitespace = whitespaceHunks[hunkIndex]
    const whitespaceOnly = whitespace?.whitespaceOnly === true
    const shown = fileShown || isWhitespaceShown(options.revealedWhitespace, hunkIndex)
    const holds = options.hideWhitespaceChanges && hunkHoldsOutline(hunk, review, choiceAnchor)
    const quiet = options.hideWhitespaceChanges && whitespaceOnly && !shown && !holds
    return { hunk, hunkIndex, whitespace, whitespaceOnly, shown, holds, quiet }
  })
  const whollyQuiet = options.hideWhitespaceChanges && hunkStates.length > 0 && hunkStates.every(each => each.quiet)
  return h.div
    .class(options.wrapLines ? styles.patch : `${styles.patch} ${styles.patchUnwrapped}`)
    .attr('data-diff-patch', '')
    .attr('data-diff-wrap', options.wrapLines ? 'on' : 'off')
    .attr('data-diff-dragging', dragActive ? '' : undefined)
    .children(
      h.div
        .class(styles.patchContent)
        .attr('data-diff-content', '')
        .children(
          whollyQuiet
            ? WhitespaceOnlyRow(h, { key: `whitespace:${file.path}:file`, path: file.path, hunkIndex: null })
            : blocks.map(block => {
                if (block._tag === 'Gap') {
                  return PatchGapRow(h, { request: options.patchExpansion.request, gap: block.gap, entry })
                }
                if (block._tag === 'OpenedLines') {
                  return PatchOpenedLines(h, {
                    path: file.path,
                    gapIndex: block.gapIndex,
                    side: block.side,
                    lines: block.lines,
                    tones: ready?.tones,
                  })
                }
                const { hunk, hunkIndex, hideHeader } = block
                const hunkState = hunkStates[hunkIndex]
                if (hunkState?.quiet === true) {
                  return h.div
                    .key(`hunk:${hunkIndex}`)
                    .attr('data-diff-hunk-block', '')
                    .children(
                      !hideHeader && h.div.class(styles.hunkHeader).attr('data-diff-hunk', '').children(hunk.header),
                      WhitespaceOnlyRow(h, { key: `whitespace:${file.path}:${hunkIndex}`, path: file.path, hunkIndex }),
                    )
                }
                const rows =
                  hunkState === undefined
                    ? realRowsOf(hunk)
                    : whitespaceRowsOf(
                        hunk,
                        hunkState.whitespace,
                        options.hideWhitespaceChanges,
                        hunkState.shown || (hunkState.whitespaceOnly && hunkState.holds),
                      )
                return HunkBlock(h, {
                  hunk,
                  hunkIndex,
                  hunks,
                  rows,
                  hideHeader,
                  filePath: file.path,
                  tones,
                  commentable,
                  chooseLines,
                  review,
                  context,
                  choiceAnchor,
                  dragActive,
                  choosingLinesActive,
                })
              }),
        ),
    )
}

const CommentCount = (h: ReviewH, { commentCount, hasMoreComments }: FileReview) =>
  commentCount > 0 &&
  h.span.class(panelClasses.chip).attr('data-diff-comments', String(commentCount)).children(commentCountLabel(commentCount, hasMoreComments))

interface FilesReview {
  readonly context: ReviewContext
  readonly threads: ReadonlyArray<ReviewThread>
  readonly allThreadsRead: boolean
}

const ChangedFile = (
  h: ReviewH,
  options: {
    readonly file: PullRequestFile
    readonly open: boolean
    readonly tones: FileTones | undefined
    readonly review: FilesReview | null
    readonly context: ReviewContext
    readonly commentable: boolean
    readonly chooseLines: boolean
    readonly wrapLines: boolean
    readonly hideWhitespaceChanges: boolean
    readonly revealedWhitespace: string
    readonly viewed: ViewedFilesHere | undefined
    readonly changedImages: ChangedImagesState
    readonly changedImageDiffKey: string
    readonly patchExpansion: PatchExpansionState
    readonly toggleFile: (path: string, open: boolean) => PullRequestDetailPanelMessage
  },
) => {
  const { file, open, tones, review, context, commentable, chooseLines, wrapLines, viewed } = options
  const patchEntry = patchExpansionFileOf(options.patchExpansion, options.changedImageDiffKey, file.path)
  const shown = context.shownDiff
  const shownTag = shown._tag
  const shownSha = shown._tag === 'AllChanges' ? shown.headSha : shown.sha
  const shownParent = shown._tag === 'OneCommit' ? shown.parentSha : null
  const visibleChoice = chooseLines ? visibleChosenLinesOf(context.chosenLines, context.shownDiff) : null
  const holdsChoice = visibleChoice !== null && visibleChoice.anchor.path === file.path && chosenLinesInFileOf(file, visibleChoice.anchor) !== null
  const choiceAnchor = holdsChoice && visibleChoice !== null ? visibleChoice.anchor : null
  const fileReview = review === null ? null : fileReviewOf({ path: file.path, hunks: file.patch === null ? [] : parsedHunksOf(file, file.patch), ...review })
  const dragActive = context.review.choosing !== null
  const choosingLinesActive = context.review.choosingLines !== null
  const liveHere = (choosingLinesActive && context.review.choosingLines?.path === file.path) || (dragActive && context.review.choosing?.path === file.path)
  const replacesMissingNote = isImagePath(file.path) && file.patch === null && missingPatchReasonOf(file) === 'no-text'
  const imageArea = isImagePath(file.path)
    ? ChangedImageArea(h, {
        file,
        pullRequest: context.pullRequest,
        shownDiff: context.shownDiff,
        diffKey: options.changedImageDiffKey,
        entry: changedImageEntryOf(options.changedImages, options.changedImageDiffKey, file.path),
      })
    : null
  const patchExpansion = {
    entry: patchEntry,
    request: {
      pullRequest: context.pullRequest,
      shownDiff:
        shown._tag === 'AllChanges'
          ? { _tag: 'AllChanges' as const, headSha: shown.headSha }
          : { _tag: 'OneCommit' as const, sha: shown.sha, parentSha: shown.parentSha },
      path: file.path,
      diffKey: options.changedImageDiffKey,
    },
  }
  const patchContent = () =>
    holdsChoice
      ? DrawnPatch(h, {
          file,
          tones,
          commentable,
          chooseLines,
          review: fileReview,
          context,
          choiceAnchor,
          wrapLines,
          hideWhitespaceChanges: options.hideWhitespaceChanges,
          revealedWhitespace: options.revealedWhitespace,
          patchExpansion,
        })
      : fileReview !== null && (hasFileReview(fileReview) || liveHere)
        ? DrawnPatch(h, {
            file,
            tones,
            commentable,
            chooseLines,
            review: fileReview,
            context,
            choiceAnchor: null,
            wrapLines,
            hideWhitespaceChanges: options.hideWhitespaceChanges,
            revealedWhitespace: options.revealedWhitespace,
            patchExpansion,
          })
        : h.lazy(
            FilePatch,
            file,
            tones,
            commentable,
            chooseLines,
            dragActive,
            choosingLinesActive,
            wrapLines,
            options.hideWhitespaceChanges,
            options.revealedWhitespace,
            patchEntry,
            options.changedImageDiffKey,
            context.pullRequest,
            shownTag,
            shownSha,
            shownParent,
          )
  return h.section
    .key(file.path)
    .class(styles.file)
    .attr('aria-label', file.path)
    .attr('data-diff-file', file.path)
    .children(
      h.h3.class(styles.fileHeading).children(
        h.button
          .attr('type', 'button')
          .class(styles.fileHead)
          .ref(FileHeadRef.at(file.path))
          .attr('aria-expanded', open ? 'true' : 'false')
          .on('click', options.toggleFile(file.path, !open))
          .children(
            h.span.class(open ? iconMasks.chevronDown : iconMasks.chevron).attr('aria-hidden', 'true'),
            h.span
              .class(styles.filePath)
              .children(file.previousPath !== null && h.span.class(styles.previousPath).children(`${file.previousPath} → `), file.path),
            file.status !== 'modified' && h.span.class(panelClasses.chip).attr('data-diff-status', file.status).children(file.status),
            fileReview !== null && CommentCount(h, fileReview),
            LineCounts(h, file),
          ),
        ViewedFileToggle(h, { file, viewed }),
      ),
      ViewedFileAside(h, { file, viewed }),
      open && (replacesMissingNote ? imageArea : imageArea === null ? patchContent() : [imageArea, patchContent()]),
      open && fileReview !== null && FileReviewLeftovers(h, fileReview),
    )
}

const ReviewBar = (h: ReviewH, context: ReviewContext) => {
  const kept = context.review.drafts.comments.length
  return (
    context.permissions.verdicts.length > 0 &&
    h.div
      .class(styles.toolbar)
      .attr('data-pr-review-bar', String(kept))
      .children(
        h.span.children(
          kept === 0
            ? 'Comment on a line from its number, or drag over several. Then submit your review.'
            : `${kept} ${kept === 1 ? 'comment' : 'comments'} in your review, not sent yet.`,
        ),
      )
  )
}

const ShowTestFilesButton = (h: ReviewH, settings: DiffSettings) =>
  h.button
    .attr('type', 'button')
    .class(`${buttonClasses.ghostSm} ${phoneTargets}`)
    .attr('data-pr-test-files-show', '')
    .on('click', PullRequestDetailPanelMessage.ChangedDiffSettings({ settings: { ...settings, hideTestFiles: false } }))
    .children('Show')

const hiddenFilesSentence = (hidden: { readonly count: number; readonly withDiscussionOrComments: number }): string =>
  `${hidden.count} test ${hidden.count === 1 ? 'file' : 'files'} hidden${
    hidden.withDiscussionOrComments === 0 ? '' : `, ${hidden.withDiscussionOrComments} with discussions or comments not sent`
  }`

const FilesList = (
  h: ReviewH,
  options: {
    readonly files: FilesListing
    readonly folds: FileFolds
    readonly tones: PullRequestFileTones
    readonly review: FilesReview | null
    readonly context: ReviewContext
    readonly commentable: boolean
    readonly chooseLines: boolean
    readonly diffSettings: DiffSettings
    readonly diffOptionsOpen: boolean
    readonly revealedFiles: ReadonlyArray<string>
    readonly revealedWhitespace: ReadonlyArray<string>
    readonly viewed?: ViewedFilesHere
    readonly changedImages: ChangedImagesState
    readonly patchExpansion: PatchExpansionState
    readonly toggleFile: (path: string, open: boolean) => PullRequestDetailPanelMessage
    readonly toggleAllFiles: (open: boolean, paths: ReadonlyArray<string>) => PullRequestDetailPanelMessage
    readonly truncatedText?: string
  },
) => {
  const { files, folds, tones, review, context, commentable, chooseLines, diffSettings, viewed, changedImages, patchExpansion } = options
  const changedImageDiffKey = changedImagesKeyOf(context.pullRequest, context.shownDiff, context.baseBranch ?? null)
  const threads = review?.threads ?? []
  const keptTestFilePaths = keptTestFilePathsOf({
    allChanges: review !== null,
    revealedFiles: options.revealedFiles,
    context,
    threads,
    missingDraftPaths: missingDraftPathsOf(files.files, context),
  })
  const drawnFiles = drawnDiffFiles(files.files, diffSettings, keptTestFilePaths)
  const hidden = hiddenTestFilesOf({ files: files.files, drawnPaths: new Set(drawnFiles.map(file => file.path)), threads, context })
  const allHidden = files.files.length > 0 && drawnFiles.length === 0 && hidden.count > 0
  const hasTestFile = files.files.some(file => isTestFilePath(file.path))
  const initiallyOpen = initiallyOpenPaths(files.files)
  const isOpen = (path: string) => folds[path] ?? initiallyOpen.has(path)
  const anyOpen = drawnFiles.some(file => isOpen(file.path))
  const hiddenSentence = hiddenFilesSentence(hidden)
  const allHiddenSentence = `${
    files.files.length === 1 ? 'The only changed file is a test file' : `All ${files.files.length} changed files are test files`
  }, hidden${hidden.withDiscussionOrComments === 0 ? '' : `, ${hidden.withDiscussionOrComments} with discussions or comments not sent`}.`
  return [
    h.div.class(styles.toolbar).children(
      h.div
        .class(styles.toolbarInfo)
        .children(
          h.span
            .class(styles.countAndHidden)
            .children(
              h.span
                .attr('data-pr-files-listed', String(files.files.length))
                .children(
                  files.truncated
                    ? (options.truncatedText ?? `The first ${files.files.length} files. Open the pull request on its forge to see the rest.`)
                    : `${files.files.length} ${files.files.length === 1 ? 'file' : 'files'}`,
                ),
              hidden.count > 0 && !allHidden && h.span.attr('data-pr-test-files-hidden', '').children(`, ${hiddenSentence}`),
            ),
          hidden.count > 0 && !allHidden && ShowTestFilesButton(h, diffSettings),
          viewed !== undefined && ViewedFilesCount(h, { files: files.files, viewed }),
        ),
      h.div.class(styles.toolbarActions).children(
        DiffOptionsMenu(h, {
          open: options.diffOptionsOpen,
          settings: diffSettings,
          showHideTestFiles: hasTestFile || diffSettings.hideTestFiles,
        }),
        drawnFiles.length > 0 &&
          h.button
            .attr('type', 'button')
            .class(`${buttonClasses.ghostSm} ${phoneTargets}`)
            .on(
              'click',
              options.toggleAllFiles(
                !anyOpen,
                drawnFiles.map(file => file.path),
              ),
            )
            .children(anyOpen ? 'Collapse all' : 'Expand all'),
      ),
    ),
    viewed !== undefined && ViewedFilesTruncatedNote(h, { viewed }),
    allHidden &&
      h.div
        .class(styles.allHidden)
        .attr('data-pr-test-files-all-hidden', '')
        .children(h.p.class(styles.allHiddenNote).children(allHiddenSentence), ShowTestFilesButton(h, diffSettings)),
    ...drawnFiles.map(file =>
      ChangedFile(h, {
        file,
        open: isOpen(file.path),
        tones: tones[file.path],
        review,
        context,
        commentable,
        chooseLines,
        wrapLines: diffSettings.wrapLines,
        hideWhitespaceChanges: diffSettings.hideWhitespaceChanges,
        revealedWhitespace: whitespaceShownFor(options.revealedWhitespace, file.path),
        viewed,
        changedImages,
        changedImageDiffKey,
        patchExpansion,
        toggleFile: options.toggleFile,
      }),
    ),
    review !== null && DraftsOffTheDiff(h, new Set(files.files.map(file => file.path)), review.context),
  ]
}

export interface FilesChangedOptions {
  readonly display: FilesDisplay
  readonly folds: FileFolds
  readonly tones: PullRequestFileTones
  readonly diffSettings?: DiffSettings
  readonly diffOptionsOpen?: boolean
  readonly revealedFiles?: ReadonlyArray<string>
  readonly revealedWhitespace: ReadonlyArray<string>
  readonly activity: ActivityDisplay
  readonly context: ReviewContext
  readonly viewed?: ViewedFilesHere
  readonly changedImages?: ChangedImagesState
  readonly patchExpansion?: PatchExpansionState
  readonly toggleFile: (path: string, open: boolean) => PullRequestDetailPanelMessage
  readonly toggleAllFiles: (open: boolean, paths: ReadonlyArray<string>) => PullRequestDetailPanelMessage
  readonly header?: View.Input<PullRequestDetailPanelMessage>
  readonly showReview: boolean
  readonly emptyText?: string
  readonly failedPrefix?: string
  readonly failedRetry?: { readonly label: string; readonly message: PullRequestDetailPanelMessage }
  readonly truncatedText?: string
}

const ONE_COMMIT_NEW_COMMITS_MESSAGE =
  'New commits were pushed; your review covers all the changes of the pull request, not only this commit; loading the new ones keeps your drafts and the commit on screen.'

export const FilesChanged = (h: ReviewH, options: FilesChangedOptions) => {
  const { display, activity, context } = options
  const diffSettings = options.diffSettings ?? defaultDiffSettings
  const review: FilesReview | null = !options.showReview
    ? null
    : activity._tag === 'Found'
      ? { context, threads: activity.activity.threads, allThreadsRead: !activity.activity.threadsTruncated }
      : { context, threads: [], allThreadsRead: false }
  const commentable = review !== null && context.permissions.verdicts.length > 0
  const chooseLines =
    !commentable && context.handoffView !== null && shownCommitOf(context.shownDiff) !== null && (!options.showReview || activity._tag !== 'Loading')
  const showsNewCommits = context.newCommits !== 'none' && !headerOffersLoadNewCommits(context.review, context.facts)
  const loadFailure =
    showsNewCommits &&
    context.loadFailure !== null &&
    context.review.dialog !== 'submit' &&
    !quickApprovalShowsLoadFailure(context.review, context.facts, context.loadFailure)
      ? context.loadFailure
      : null
  return h.section
    .class(styles.files)
    .attr('aria-label', 'Files changed')
    .children(
      options.header,
      review !== null && activity._tag === 'Failed' && PanelParts.error(h, { message: `The review comments could not be read: ${activity.message}` }),
      review !== null &&
        activity._tag === 'Found' &&
        activity.refetchFailure !== null &&
        PanelParts.error(h, { message: `The review comments could not be read again: ${activity.refetchFailure}` }),
      review !== null &&
        activity._tag === 'Found' &&
        activity.activity.threadsTruncated &&
        h.p.class(styles.note).children('Some discussions are not read yet, so their threads are missing from this diff. The Conversation view has the rest.'),
      showsNewCommits &&
        NewCommitsNotice(h, context.newCommits, {
          ...(options.showReview ? null : { message: ONE_COMMIT_NEW_COMMITS_MESSAGE }),
          loadFailure,
        }),
      review !== null && ReviewBar(h, context),
      display._tag === 'Found' &&
        display.files.files.length > 0 &&
        chooseLines &&
        h.p
          .class(styles.chooseHint)
          .attr('data-pr-choose-lines-hint', '')
          .children('Choose a line from its number to add it to a thread. Shift-click another number to cover several lines.'),
      options.viewed !== undefined && ViewedFilesReadProblem(h, { viewed: options.viewed }),
      display._tag === 'Loading' && PanelParts.loading(h, { label: 'Loading the changed files', rows: 6, marker: 'data-pr-files-loading' }),
      display._tag === 'Failed' && PanelParts.error(h, { message: `${options.failedPrefix ?? 'The changed files could not be read'}: ${display.message}` }),
      display._tag === 'Failed' &&
        options.failedRetry !== undefined &&
        h.button.attr('type', 'button').class(buttonClasses.secondarySm).on('click', options.failedRetry.message).children(options.failedRetry.label),
      display._tag === 'Found' &&
        display.refetchFailure !== null &&
        PanelParts.error(h, { message: `The changed files could not be read again: ${display.refetchFailure}` }),
      display._tag === 'Found' &&
        (display.files.files.length === 0
          ? h.p
              .class(styles.note)
              .attr('data-pr-files-empty', '')
              .children(options.emptyText ?? 'This pull request changes no files.')
          : FilesList(h, {
              files: display.files,
              folds: options.folds,
              tones: options.tones,
              diffSettings,
              diffOptionsOpen: options.diffOptionsOpen ?? false,
              revealedFiles: options.revealedFiles ?? [],
              revealedWhitespace: options.revealedWhitespace,
              review,
              context,
              commentable,
              chooseLines,
              ...(options.viewed === undefined ? null : { viewed: options.viewed }),
              changedImages: options.changedImages ?? { diffKey: '', entries: {} },
              patchExpansion: options.patchExpansion ?? initialPatchExpansionState,
              toggleFile: options.toggleFile,
              toggleAllFiles: options.toggleAllFiles,
              ...(options.truncatedText === undefined ? null : { truncatedText: options.truncatedText }),
            })),
    )
}
