import { describe, expect, it } from '@effect/vitest'
import { captureConversationAnchor, conversationScrollAction, conversationScrollParentOf, restoreConversationAnchor } from './conversation-scroll-anchor.ts'
import type {
  ConversationScrollBox,
  ConversationScrollDocument,
  ConversationScrollElement,
  ConversationScrollEntry,
  ConversationScrollNode,
} from './conversation-scroll-anchor.ts'

const box = (top: number, bottom = top + 100): ConversationScrollBox => ({ top, bottom })

class FakeEntry implements ConversationScrollEntry {
  readonly key: string
  top: number

  constructor(key: string, top: number) {
    this.key = key
    this.top = top
  }

  getAttribute(name: string): string | null {
    return name === 'data-pr-conversation-entry' ? this.key : null
  }

  getBoundingClientRect(): ConversationScrollBox {
    return box(this.top)
  }
}

class FakeElement implements ConversationScrollElement {
  scrollTop = 0
  scrollHeight: number
  clientHeight: number
  parentElement: FakeElement | null = null
  readonly style: { overflowY: string }
  readonly rect: ConversationScrollBox

  constructor(options: { readonly scrollHeight?: number; readonly clientHeight?: number; readonly overflowY?: string; readonly top?: number } = {}) {
    this.scrollHeight = options.scrollHeight ?? 0
    this.clientHeight = options.clientHeight ?? 0
    this.style = { overflowY: options.overflowY ?? 'visible' }
    this.rect = box(options.top ?? 0)
  }

  getBoundingClientRect(): ConversationScrollBox {
    return this.rect
  }
}

const fakeWorld = (entries: ReadonlyArray<FakeEntry>, panel: FakeElement) => {
  const documentScroller = new FakeElement({ scrollHeight: 2000, clientHeight: 800, overflowY: 'auto' })
  const document: ConversationScrollDocument = {
    scrollingElement: documentScroller,
    documentElement: documentScroller,
    defaultView: {
      getComputedStyle: element => ({ overflowY: element === panel ? panel.style.overflowY : 'visible' }),
    },
  }
  const node: ConversationScrollNode = {
    ownerDocument: document,
    parentElement: panel,
    querySelectorAll: () => entries,
  }
  return { node, documentScroller, panel }
}

describe('conversation scroll anchor', () => {
  it('restores the scroll only after a deeper load, never on a read at the same depth', () => {
    const entry = new FakeEntry('comment:c1', 50)
    const panel = new FakeElement()
    const { node, documentScroller } = fakeWorld([entry], panel)
    const snapshot = captureConversationAnchor(node)
    expect(snapshot).toEqual({ key: 'comment:c1', offset: 50 })

    entry.top = 250
    expect(conversationScrollAction({ depth: 2, layout: 'oldest' }, { depth: 2, layout: 'oldest' })).toBe('measure')
    expect(conversationScrollAction({ depth: 2, layout: 'oldest' }, { depth: 2, layout: 'newest' })).toBe('measure')
    expect(documentScroller.scrollTop).toBe(0)

    expect(conversationScrollAction({ depth: 2, layout: 'oldest' }, { depth: 3, layout: 'oldest' })).toBe('restore')
    expect(snapshot).not.toBeNull()
    if (snapshot !== null) {
      expect(restoreConversationAnchor(node, snapshot)).toBe(true)
    }
    expect(documentScroller.scrollTop).toBe(200)
  })

  it('finds the scroller again at each measure and each correction', () => {
    const entry = new FakeEntry('comment:c1', 130)
    const panel = new FakeElement({ top: 100 })
    const { node, documentScroller } = fakeWorld([entry], panel)
    expect(conversationScrollParentOf(node)).toBe(documentScroller)
    const before = captureConversationAnchor(node)
    expect(before).toEqual({ key: 'comment:c1', offset: 130 })

    panel.scrollHeight = 1000
    panel.clientHeight = 400
    panel.style.overflowY = 'auto'
    expect(conversationScrollParentOf(node)).toBe(panel)
    const after = captureConversationAnchor(node)
    expect(after).toEqual({ key: 'comment:c1', offset: 30 })

    entry.top = 230
    expect(after).not.toBeNull()
    if (after !== null) {
      expect(restoreConversationAnchor(node, after)).toBe(true)
    }
    expect(panel.scrollTop).toBe(100)
    expect(documentScroller.scrollTop).toBe(0)
  })
})
