import { describe, expect, it } from '@effect/vitest'
import { FILE_TREE_COMPACT_BELOW_PX, fileTreePaneCompactOf, fileTreePaneContainerOf, fileTreePaneContentWidth } from './file-tree-layout-probe.ts'

interface FakeNode {
  readonly name: string
  closest(selector: string): FakeNode | null
}

const fakeNode = (name: string, closest: (selector: string) => FakeNode | null): FakeNode => ({ name, closest })

describe('file tree layout probe', () => {
  it('measures the workbench pane container that paneCompact asks, not the page lane', () => {
    const pane = fakeNode('pane', () => null)
    const lane = fakeNode('lane', selector => (selector === '[data-wb-body]' ? pane : null))
    expect(fileTreePaneContainerOf(lane)).toBe(pane)
  })

  it('falls back to the node when there is no workbench pane ancestor', () => {
    const node = fakeNode('node', () => null)
    expect(fileTreePaneContainerOf(node)).toBe(node)
  })

  it('measures the content box without the scrollbar and the inline padding', () => {
    const borderBoxWidth = 680
    const scrollbarWidth = 15
    const clientWidth = borderBoxWidth - scrollbarWidth
    expect(fileTreePaneContentWidth(clientWidth, 16, 12)).toBe(637)
    expect(fileTreePaneCompactOf(clientWidth, 16, 12)).toBe(true)
    expect(FILE_TREE_COMPACT_BELOW_PX).toBe(672)
  })
})
