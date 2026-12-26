import { Mount } from '@effect/ui'
import { Effect, Queue, Stream } from 'effect'

export const FILE_TREE_COMPACT_BELOW_PX = 42 * 16

export const fileTreePaneContainerOf = <N extends { closest(selector: string): N | null }>(node: N): N => node.closest('[data-wb-body]') ?? node

export const fileTreePaneContentWidth = (clientWidth: number, paddingInlineStart: number, paddingInlineEnd: number): number =>
  Math.max(0, clientWidth - paddingInlineStart - paddingInlineEnd)

export const fileTreePaneCompactOf = (clientWidth: number, paddingInlineStart: number, paddingInlineEnd: number): boolean =>
  fileTreePaneContentWidth(clientWidth, paddingInlineStart, paddingInlineEnd) < FILE_TREE_COMPACT_BELOW_PX

export const fileTreePaneContentWidthOf = (pane: HTMLElement): number => {
  const style = getComputedStyle(pane)
  const paddingInlineStart = Number.parseFloat(style.paddingInlineStart) || 0
  const paddingInlineEnd = Number.parseFloat(style.paddingInlineEnd) || 0
  return fileTreePaneContentWidth(pane.clientWidth, paddingInlineStart, paddingInlineEnd)
}

export const FileTreeLayoutProbe = Mount.makeStream('FileTreeLayoutProbe', { args: {} }, (node: HTMLElement) =>
  Stream.callback<boolean>(queue =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let last: boolean | null = null
        const pane = fileTreePaneContainerOf(node)
        const header = node.querySelector<HTMLElement>('[data-panel-header]')
        const measureHeader = () => {
          const height = header?.getBoundingClientRect().height ?? 0
          if (height > 0) {
            node.style.setProperty('--pr-file-tree-top', `${Math.ceil(height + 8)}px`)
          }
        }
        const measure = () => {
          measureHeader()
          const compact = fileTreePaneContentWidthOf(pane) < FILE_TREE_COMPACT_BELOW_PX
          if (compact !== last) {
            last = compact
            Queue.offerUnsafe(queue, compact)
          }
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(pane)
        if (header !== null) {
          observer.observe(header)
        }
        return () => observer.disconnect()
      }),
      disconnect => Effect.sync(disconnect),
    ),
  ),
)
