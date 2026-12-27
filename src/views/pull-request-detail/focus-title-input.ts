import { Command } from '@effect/ui'
import { HtmlCommand } from '@effect/ui/html'
import { Effect, Option } from 'effect'
import { focusIsFree } from '../pull-request-review/focus-quick-approval.ts'
import type { FocusDocument, FocusNode } from '../pull-request-review/focus-quick-approval.ts'
import { TitleEditInputRef } from './pull-request-title-editor.ts'

const TITLE_EDIT_ATTRIBUTES = ['data-pr-title-edit-button', 'data-pr-title-input', 'data-pr-title-cancel', 'data-pr-title-save'] as const

const carriesAttribute = (node: FocusNode, name: string): boolean => typeof node.getAttribute === 'function' && node.getAttribute(name) !== null

const isInTitleEditor = (node: FocusNode): boolean => {
  let current: FocusNode | null | undefined = node
  while (current !== null && current !== undefined) {
    const at: FocusNode = current
    if (TITLE_EDIT_ATTRIBUTES.some(name => carriesAttribute(at, name))) {
      return true
    }
    current = at.parentElement
  }
  return false
}

export const titleEditFocusIsFree = (document: FocusDocument): boolean => focusIsFree(document, isInTitleEditor)

export const FocusTitleInputIfFree = Command.make('pr-cockpit/FocusTitleInputIfFree', { args: {} }, () =>
  Effect.gen(function* () {
    const measured = yield* HtmlCommand.Measure.make({ ref: TitleEditInputRef }).effect
    if (Option.isNone(measured)) {
      return { found: false, focused: false }
    }
    const document = globalThis.document
    if (document === undefined || !titleEditFocusIsFree(document)) {
      return { found: true, focused: false }
    }
    const result = yield* HtmlCommand.Focus.make({ ref: TitleEditInputRef }).effect
    return { found: result.found, focused: result.found }
  }),
)
