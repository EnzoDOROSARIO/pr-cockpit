import { Component, Mount } from '@effect/ui'
import { Effect } from 'effect'

export const rowAfterKey = (key: string, row: number, rows: number): number | null => {
  if (rows === 0) {
    return null
  }
  switch (key) {
    case 'ArrowDown':
      return (row + 1) % rows
    case 'ArrowUp':
      return row <= 0 ? rows - 1 : row - 1
    case 'Home':
      return 0
    case 'End':
      return rows - 1
    default:
      return null
  }
}

export const MoveFocusWithArrows = Mount.make('MoveFocusWithArrows', { args: {} }, (menu: HTMLElement) =>
  Effect.sync(() => {
    menu.addEventListener('keydown', event => {
      const buttons = [...menu.querySelectorAll('button')]
      const focused = buttons.findIndex(button => button.matches(':focus'))
      const next = event.altKey || event.ctrlKey || event.metaKey ? null : rowAfterKey(event.key, focused, buttons.length)
      if (next !== null) {
        event.preventDefault()
        buttons[next]?.focus()
      }
    })
    return Component.noop
  }),
)
