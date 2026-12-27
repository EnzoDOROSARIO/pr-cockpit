import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { MergeMethod } from '../../domain/forge-capabilities.ts'
import type { ForgeCapabilities } from '../../domain/forge-capabilities.ts'
import { PullRequestAction, pullRequestActionRefusal } from '../../domain/pull-request-action.ts'
import type { PullRequestActionRefusalContext } from '../../domain/pull-request-action.ts'
import type { PullRequestDetail, PullRequestMergeFacts } from '../../domain/pull-request-detail.ts'
import type { ChecksState } from '../../domain/pull-request.ts'
import type { InlineConfirmState } from './inline-confirm.ts'
import type { PullRequestActionControl } from './pull-request-action-state.ts'

export const autoMergeMethodLabel = (method: MergeMethod): string => {
  switch (method) {
    case 'merge':
      return 'Auto-merge (merge)'
    case 'squash':
      return 'Auto-merge (squash and merge)'
    case 'rebase':
      return 'Auto-merge (rebase and merge)'
  }
}

export const mergeMethodChoiceLabel = (method: MergeMethod): string => {
  switch (method) {
    case 'merge':
      return 'Merge'
    case 'squash':
      return 'Squash and merge'
    case 'rebase':
      return 'Rebase and merge'
  }
}

export const autoMergeTooltip = (label: string): string => `${label}: the host will merge this on its own once its requirements are met`

export const allowedAutoMergeMethods = (merge: PullRequestMergeFacts, capabilities: ForgeCapabilities): ReadonlyArray<MergeMethod> =>
  capabilities.mergeMethods.filter(method => merge.allowedMergeMethods.includes(method))

export const resolveAutoMergeMethod = (
  allowed: ReadonlyArray<MergeMethod>,
  defaultMethod: MergeMethod | null,
  selectedMethod: MergeMethod | null,
): MergeMethod | null =>
  selectedMethod !== null && allowed.includes(selectedMethod)
    ? selectedMethod
    : defaultMethod !== null && allowed.includes(defaultMethod)
      ? defaultMethod
      : (allowed[0] ?? null)

export const AutoMergeState = Schema.Struct({
  selectedMethod: Schema.NullOr(MergeMethod),
  armedHeadSha: Schema.NullOr(Schema.String),
})
export type AutoMergeState = typeof AutoMergeState.Type

export const initialAutoMergeState: AutoMergeState = { selectedMethod: null, armedHeadSha: null }

export const AutoMergeMessage = UiSchema.TaggedEnum({
  SelectedMethod: { method: MergeMethod },
  PressedEnableAutoMerge: {},
  Disarmed: {},
})
export type AutoMergeMessage = typeof AutoMergeMessage.Type

const refusalContextOf = (detail: PullRequestDetail, capabilities: ForgeCapabilities, forgeName: string): PullRequestActionRefusalContext => ({
  capabilities,
  merge: detail.merge,
  state: detail.state,
  isDraft: detail.isDraft,
  mergeability: detail.mergeability,
  autoMerge: detail.autoMerge,
  forgeName,
  number: detail.number,
})

export const canEnableAutoMerge = (detail: PullRequestDetail, capabilities: ForgeCapabilities, method: MergeMethod | null, forgeName: string): boolean =>
  method !== null &&
  detail.headSha !== '' &&
  pullRequestActionRefusal(
    PullRequestAction.cases['enable-auto-merge'].make({ method, expectedHeadSha: detail.headSha }),
    refusalContextOf(detail, capabilities, forgeName),
  ) === null

export const canDisableAutoMerge = (detail: PullRequestDetail, capabilities: ForgeCapabilities, forgeName: string): boolean =>
  pullRequestActionRefusal(PullRequestAction.cases['disable-auto-merge'].make({}), refusalContextOf(detail, capabilities, forgeName)) === null

const canMergeNow = (detail: PullRequestDetail, capabilities: ForgeCapabilities, method: MergeMethod | null, forgeName: string): boolean =>
  method !== null &&
  detail.headSha !== '' &&
  detail.state === 'open' &&
  !detail.isDraft &&
  detail.mergeability !== 'conflicting' &&
  detail.merge.status !== 'conflicting' &&
  pullRequestActionRefusal(
    PullRequestAction.cases.merge.make({ method, expectedHeadSha: detail.headSha }),
    refusalContextOf(detail, capabilities, forgeName),
  ) === null

export const isConflicting = (detail: Pick<PullRequestDetail, 'mergeability' | 'merge'>): boolean =>
  detail.mergeability === 'conflicting' || detail.merge.status === 'conflicting'

export const autoMergeStandaloneControlOf = (input: {
  readonly detail: PullRequestDetail
  readonly capabilities: ForgeCapabilities
  readonly checksRollup: ChecksState
  readonly selectedMethod: MergeMethod | null
  readonly forgeName: string
}): 'enable-auto-merge' | 'auto-merge-armed' | null => {
  const { detail } = input
  if (detail.state !== 'open') {
    return null
  }
  if (isConflicting(detail)) {
    return null
  }
  if (detail.isDraft) {
    return null
  }
  if (detail.autoMerge !== null) {
    return 'auto-merge-armed'
  }
  if (input.checksRollup !== 'passing' && canEnableAutoMerge(detail, input.capabilities, input.selectedMethod, input.forgeName)) {
    return 'enable-auto-merge'
  }
  return null
}

export interface AutoMergeControlFacts {
  readonly control: PullRequestActionControl
  readonly selectedMethod: MergeMethod | null
  readonly armedMethod: MergeMethod | null
  readonly enableMethod: MergeMethod | null
}

export const autoMergeControlOf = (input: {
  readonly detail: PullRequestDetail
  readonly capabilities: ForgeCapabilities
  readonly checksRollup: ChecksState
  readonly selectedMethod: MergeMethod | null
  readonly baseControl: PullRequestActionControl
  readonly forgeName: string
}): AutoMergeControlFacts => {
  const allowed = allowedAutoMergeMethods(input.detail.merge, input.capabilities)
  const selectedMethod = resolveAutoMergeMethod(allowed, input.detail.merge.defaultMergeMethod, input.selectedMethod)
  const standalone = autoMergeStandaloneControlOf({
    detail: input.detail,
    capabilities: input.capabilities,
    checksRollup: input.checksRollup,
    selectedMethod,
    forgeName: input.forgeName,
  })
  return {
    control: standalone ?? input.baseControl,
    selectedMethod,
    armedMethod: input.detail.state === 'open' && input.detail.autoMerge !== null ? input.detail.autoMerge.method : null,
    enableMethod: selectedMethod,
  }
}

export const autoMergeMenuControlOf = (input: {
  readonly detail: PullRequestDetail
  readonly capabilities: ForgeCapabilities
  readonly checksRollup: ChecksState
  readonly selectedMethod: MergeMethod | null
  readonly forgeName: string
}): {
  readonly control: 'enable-auto-merge' | 'auto-merge-armed' | null
  readonly selectedMethod: MergeMethod | null
  readonly canMergeNow: boolean
  readonly canEnable: boolean
  readonly canDisable: boolean
} => {
  const { detail } = input
  const allowed = allowedAutoMergeMethods(detail.merge, input.capabilities)
  const selectedMethod = resolveAutoMergeMethod(allowed, detail.merge.defaultMergeMethod, input.selectedMethod)
  const control = autoMergeStandaloneControlOf({ ...input, selectedMethod })
  return {
    control,
    selectedMethod,
    canMergeNow: canMergeNow(detail, input.capabilities, selectedMethod, input.forgeName),
    canEnable: detail.state === 'open' && canEnableAutoMerge(detail, input.capabilities, selectedMethod, input.forgeName),
    canDisable: detail.state === 'open' && detail.autoMerge !== null && canDisableAutoMerge(detail, input.capabilities, input.forgeName),
  }
}

export const clearAutoMergeArmedHead = (state: AutoMergeState): AutoMergeState => (state.armedHeadSha === null ? state : { ...state, armedHeadSha: null })

export const autoMergeAfterConfirm = (state: AutoMergeState, actionId: string, headSha: string): AutoMergeState =>
  actionId === 'enable-auto-merge' && headSha !== '' ? { ...state, armedHeadSha: headSha } : clearAutoMergeArmedHead(state)

export const normalizeAutoMergeAfterDetail = (
  state: AutoMergeState,
  detail: PullRequestDetail,
  capabilities: ForgeCapabilities,
): { readonly state: AutoMergeState; readonly clearEnableConfirm: boolean } => {
  const allowed = allowedAutoMergeMethods(detail.merge, capabilities)
  const selectedMethod = state.selectedMethod !== null && !allowed.includes(state.selectedMethod) ? null : state.selectedMethod
  const clearEnableConfirm =
    state.armedHeadSha !== null &&
    (state.armedHeadSha !== detail.headSha ||
      detail.state !== 'open' ||
      detail.isDraft ||
      isConflicting(detail) ||
      detail.autoMerge !== null ||
      !detail.merge.autoMergeAllowed ||
      detail.merge.status === 'clean' ||
      detail.merge.status === 'unstable' ||
      !capabilities.actions.includes('enable-auto-merge') ||
      !detail.merge.viewerPermissions.includes('enable-auto-merge'))
  const armedHeadSha = clearEnableConfirm ? null : state.armedHeadSha
  const next = selectedMethod === state.selectedMethod && armedHeadSha === state.armedHeadSha ? state : { ...state, selectedMethod, armedHeadSha }
  return { state: next, clearEnableConfirm }
}

export const clearEnableAutoMergeConfirm = (confirm: InlineConfirmState | null, clear: boolean): InlineConfirmState | null =>
  clear && confirm?.actionId === 'enable-auto-merge' ? null : confirm
