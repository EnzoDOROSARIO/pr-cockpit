import { Schema } from 'effect'
import { ConversationChoice, defaultConversationChoice, switchedConversationOrder, toggledConversationFilter } from './conversation-choice.ts'
import type { ConversationMessage } from './conversation-message.ts'

export const ConversationState = Schema.Struct({
  restored: Schema.Boolean,
  choice: ConversationChoice,
  menuOpen: Schema.Boolean,
  showAll: Schema.Boolean,
  revealed: Schema.Array(Schema.String),
  touchedHere: Schema.Array(Schema.String),
})
export type ConversationState = typeof ConversationState.Type

export const initialConversationState: ConversationState = {
  restored: false,
  choice: defaultConversationChoice,
  menuOpen: false,
  showAll: false,
  revealed: [],
  touchedHere: [],
}

export const conversationTransition = (state: ConversationState, message: ConversationMessage): ConversationState => {
  switch (message._tag) {
    case 'LoadedConversationChoice':
      return { ...state, restored: true, choice: message.choice }
    case 'KeptConversationChoice':
      return state
    case 'OpenedConversationFilterMenu':
      return state.menuOpen ? state : { ...state, menuOpen: true }
    case 'ClosedConversationFilterMenu':
      return state.menuOpen ? { ...state, menuOpen: false } : state
    case 'ToggledConversationFilter':
      return {
        ...state,
        choice: toggledConversationFilter(state.choice, message.filter, message.checked),
        showAll: false,
        touchedHere: [],
      }
    case 'SwitchedConversationOrder':
      return { ...state, choice: { ...state.choice, order: switchedConversationOrder(state.choice.order) } }
    case 'ToggledShownHiddenRemarks':
      return { ...state, showAll: !state.showAll }
    case 'RevealedRemarkId':
      return state.revealed.includes(message.remarkId) ? state : { ...state, revealed: [...state.revealed, message.remarkId] }
    case 'TouchedRemark':
      return state.touchedHere.includes(message.remarkId) ? state : { ...state, touchedHere: [...state.touchedHere, message.remarkId] }
    case 'ClickedLoadMoreConversation':
    case 'CompletedFocusLoadedRemark':
    case 'CompletedRemarkMark':
      return state
  }
}
