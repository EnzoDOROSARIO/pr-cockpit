import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import type { ConversationState } from './conversation-state.ts'

export interface ConversationScrollSnapshot {
  readonly key: string
  readonly offset: number
}

export interface ConversationScrollStep {
  readonly depth: number
  readonly layout: string
}

export interface ConversationScrollBox {
  readonly top: number
  readonly bottom: number
}

export interface ConversationScrollEntry {
  getAttribute(name: string): string | null
  getBoundingClientRect(): ConversationScrollBox
}

export interface ConversationScrollElement {
  scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
  readonly parentElement: ConversationScrollElement | null
  getBoundingClientRect(): ConversationScrollBox
}

export interface ConversationScrollDocument {
  readonly scrollingElement: ConversationScrollElement | null
  readonly documentElement: ConversationScrollElement
  readonly defaultView: {
    getComputedStyle(element: ConversationScrollElement): { readonly overflowY: string | undefined }
  } | null
}

export interface ConversationScrollNode {
  readonly ownerDocument: ConversationScrollDocument
  readonly parentElement: ConversationScrollElement | null
  querySelectorAll(selector: string): ArrayLike<ConversationScrollEntry>
}

export type ConversationScrollAction = 'restore' | 'measure'

export const conversationScrollAction = (previous: ConversationScrollStep, next: ConversationScrollStep): ConversationScrollAction =>
  next.depth > previous.depth ? 'restore' : 'measure'

export const conversationScrollParentOf = (node: ConversationScrollNode): ConversationScrollElement => {
  const document = node.ownerDocument
  const view = document.defaultView
  let current = node.parentElement
  while (current !== null) {
    const style = view?.getComputedStyle(current)
    if (style !== undefined && /(auto|scroll|overlay)/u.test(style.overflowY ?? '') && current.scrollHeight > current.clientHeight + 1) {
      return current
    }
    current = current.parentElement
  }
  return document.scrollingElement ?? document.documentElement
}

const viewportTopOf = (scroller: ConversationScrollElement, document: ConversationScrollDocument): number =>
  scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top

export const captureConversationAnchor = (node: ConversationScrollNode): ConversationScrollSnapshot | null => {
  const document = node.ownerDocument
  const scroller = conversationScrollParentOf(node)
  const entries = node.querySelectorAll('[data-pr-conversation-entry]')
  if (entries.length === 0) {
    return null
  }
  const top = viewportTopOf(scroller, document)
  let low = 0
  let high = entries.length - 1
  let found = entries.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const entry = entries[middle]
    if (entry === undefined) {
      break
    }
    if (entry.getBoundingClientRect().bottom <= top + 1) {
      low = middle + 1
    } else {
      found = middle
      high = middle - 1
    }
  }
  const anchor = entries[found]
  const key = anchor?.getAttribute('data-pr-conversation-entry') ?? null
  if (anchor === undefined || key === null) {
    return null
  }
  return { key, offset: anchor.getBoundingClientRect().top - top }
}

const anchorOf = (node: ConversationScrollNode, key: string): ConversationScrollEntry | null => {
  const entries = node.querySelectorAll('[data-pr-conversation-entry]')
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]
    if (entry?.getAttribute('data-pr-conversation-entry') === key) {
      return entry
    }
  }
  return null
}

export const restoreConversationAnchor = (node: ConversationScrollNode, snapshot: ConversationScrollSnapshot): boolean => {
  const document = node.ownerDocument
  const anchor = anchorOf(node, snapshot.key)
  if (anchor === null) {
    return false
  }
  const scroller = conversationScrollParentOf(node)
  const top = viewportTopOf(scroller, document)
  const current = anchor.getBoundingClientRect().top - top
  const delta = current - snapshot.offset
  if (Math.abs(delta) > 0.5) {
    scroller.scrollTop += delta
  }
  return true
}

export const conversationScrollLayoutKey = (conversation: ConversationState): string =>
  JSON.stringify([
    conversation.choice.order,
    conversation.choice.filters['bots'] === true,
    conversation.choice.filters['resolved'] === true,
    conversation.choice.filters['events'] === true,
    conversation.showAll,
    conversation.revealed,
    conversation.touchedHere,
  ])

export const ConversationScrollAnchor = Mount.make(
  'ConversationScrollAnchor',
  { args: { activity: Schema.Any, layout: Schema.String, depth: Schema.Int } },
  (node: HTMLElement, args, changes) =>
    Effect.gen(function* () {
      const document = node.ownerDocument
      const view = document.defaultView
      let snapshot: ConversationScrollSnapshot | null = captureConversationAnchor(node)
      let previous: ConversationScrollStep = { depth: args.depth, layout: args.layout }
      let scanFrame: number | null = null
      let correctionFrame: number | null = null
      let correctionGeneration = 0
      let correcting = false
      let disposed = false
      const requestFrame = (run: () => void): number | null => {
        if (view !== null) {
          return view.requestAnimationFrame(run)
        }
        queueMicrotask(run)
        return null
      }
      const cancelScan = () => {
        if (scanFrame !== null && view !== null) {
          view.cancelAnimationFrame(scanFrame)
        }
        scanFrame = null
      }
      const cancelCorrection = () => {
        correctionGeneration += 1
        correcting = false
        if (correctionFrame !== null && view !== null) {
          view.cancelAnimationFrame(correctionFrame)
        }
        correctionFrame = null
      }
      const scanNow = () => {
        if (!disposed && !correcting) {
          snapshot = captureConversationAnchor(node)
        }
      }
      const scanSoon = () => {
        if (disposed || correcting || scanFrame !== null) {
          return
        }
        const frame = requestFrame(() => {
          if (scanFrame === frame) {
            scanFrame = null
          }
          scanNow()
        })
        scanFrame = frame
      }
      const startCorrection = () => {
        cancelScan()
        cancelCorrection()
        correcting = true
        const generation = correctionGeneration
        const step = (remaining: number) => {
          if (disposed || generation !== correctionGeneration) {
            return
          }
          if (snapshot === null) {
            correcting = false
            correctionFrame = null
            scanNow()
            return
          }
          restoreConversationAnchor(node, snapshot)
          if (remaining <= 0) {
            correcting = false
            correctionFrame = null
            scanNow()
            return
          }
          correctionFrame = requestFrame(() => {
            correctionFrame = null
            step(remaining - 1)
          })
        }
        step(6)
      }
      const onScroll = () => scanSoon()
      const onClickCapture = () => scanNow()
      const onLayoutEvent = () => scanSoon()
      document.addEventListener('scroll', onScroll, { capture: true, passive: true })
      node.addEventListener('click', onClickCapture, true)
      node.addEventListener('click', onLayoutEvent)
      node.addEventListener('keyup', onLayoutEvent)
      node.addEventListener('input', onLayoutEvent)
      node.addEventListener('focusin', onLayoutEvent)
      node.addEventListener('focusout', onLayoutEvent)
      view?.addEventListener('resize', onLayoutEvent)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          disposed = true
          document.removeEventListener('scroll', onScroll, true)
          node.removeEventListener('click', onClickCapture, true)
          node.removeEventListener('click', onLayoutEvent)
          node.removeEventListener('keyup', onLayoutEvent)
          node.removeEventListener('input', onLayoutEvent)
          node.removeEventListener('focusin', onLayoutEvent)
          node.removeEventListener('focusout', onLayoutEvent)
          view?.removeEventListener('resize', onLayoutEvent)
          cancelScan()
          cancelCorrection()
        }),
      )
      yield* Stream.runForEach(changes, next =>
        Effect.sync(() => {
          const action = conversationScrollAction(previous, next)
          previous = { depth: next.depth, layout: next.layout }
          if (action === 'restore') {
            startCorrection()
            return
          }
          scanSoon()
        }),
      )
      return Component.noop
    }),
)
