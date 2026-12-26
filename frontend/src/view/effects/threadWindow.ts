import { createEffect, createSignal, on, onCleanup, type Accessor } from 'solid-js'
import type { ThreadPostListHandle } from '../components/ThreadPostList'
import { threadVisibleBounds } from './scroll'
import type { ThreadPostBounds } from './threadViewport'

function markerHeight(index: number) {
  return index === 0 ? 26 : 18
}

export function createThreadWindow(
  ids: Accessor<readonly string[]>,
  revision: Accessor<number>,
  markerIndex: Accessor<number | null>,
  view: Accessor<ThreadPostListHandle | undefined>,
  column: Accessor<HTMLElement | undefined>,
  measureHost: Accessor<HTMLElement | undefined>,
  measure: (host: HTMLElement, ids: readonly string[], sizes: Map<string, number>) => void,
  canPinBottom: () => boolean,
  active: Accessor<boolean>,
) {
  const [layout, setLayout] = createSignal({ markerId: null as string | null, firstMarker: false })
  const [count, setCount] = createSignal(0)
  const sizes = new Map<string, number>()
  let marker: number | null = null
  let width = 0
  let disposed = false
  let queued = false
  const scroller = () => view()?.dom.viewport
  const inset = (node: HTMLElement) => {
    const content = column()
    return (parseFloat(getComputedStyle(node).scrollPaddingTop) || 0)
      - (content ? parseFloat(getComputedStyle(content).paddingTop) || 0 : 0)
  }

  const cardTop = (index: number) => (view()?.sizes.cache.getOffset(index) ?? 0) + (index === marker ? markerHeight(index) : 0)
  const anchor = (node: HTMLElement, preserveBottom = true) => {
    const y = node.scrollTop
    const index = view()?.sizes.cache.indexAtOffset(y + inset(node)) ?? 0
    const pin = preserveBottom && canPinBottom() && y > 0 && y >= node.scrollHeight - node.clientHeight - 1
    return { id: view()?.list.getItemAt(index)?.id, offset: y - cardTop(index), y, pin }
  }
  const restore = (node: HTMLElement, previous: ReturnType<typeof anchor>) => {
    const index = previous.id ? view()?.list.getIndexById(previous.id) ?? -1 : -1
    if (previous.pin) node.scrollTop = node.scrollHeight
    else if (index >= 0 && previous.y > 0) node.scrollTop = cardTop(index) + previous.offset
  }
  const rebuild = () => {
    queued = false
    if (disposed || !active()) return
    const node = scroller()
    const host = measureHost()
    const list = view()?.list
    if (!node || !host || !list) return
    const nextWidth = host.getBoundingClientRect().width
    if (!nextWidth) return
    const next = ids()
    const previous = anchor(node, next.length <= list.total)
    if (width !== nextWidth) sizes.clear()
    width = nextWidth
    const missing = next.filter(id => !sizes.has(id))
    if (missing.length) measure(host, missing, sizes)
    marker = markerIndex()
    const height = (id: string, index: number) => sizes.get(id)! + (index === marker ? markerHeight(index) : 0)
    setLayout({ markerId: marker === null ? null : next[marker], firstMarker: marker === 0 })
    if (next.length !== list.total || next.some((id, i) => list.items[i].id !== id)) {
      const current = new Set(next)
      for (const id of sizes.keys()) if (!current.has(id)) sizes.delete(id)
      list.setItems(next.map((id, i) => ({ id, height: height(id, i) })))
    } else {
      list.items.forEach((item, i) => {
        const size = height(item.id, i)
        if (item.height === size) return
        item.height = size
        list.remeasureItem(i)
      })
    }
    restore(node, previous)
    setCount(next.length)
  }
  const schedule = () => {
    if (queued || disposed) return
    queued = true
    queueMicrotask(rebuild)
  }
  const invalidate = (id?: string) => {
    if (id === undefined) sizes.clear()
    else sizes.delete(id)
    schedule()
  }

  createEffect(on([active, ids, () => ids().length, revision, markerIndex, measureHost, view], schedule))
  createEffect(() => {
    const host = measureHost()
    if (!host) return
    let resizeTimer: number | undefined
    const observer = new ResizeObserver(([entry]) => {
      clearTimeout(resizeTimer)
      if (entry.contentRect.width !== width) resizeTimer = window.setTimeout(schedule, width ? 100 : 0)
    })
    observer.observe(host)
    onCleanup(() => { clearTimeout(resizeTimer); observer.disconnect() })
  })

  const recordHeight = (element: Element, size: number, beforeChange?: () => void) => {
    const list = view()?.list
    const index = Number(element.parentElement?.dataset.index)
    const item = list?.getItemAt(index)
    if (!list || !item || !size || item.height === size) return false
    beforeChange?.()
    sizes.set(item.id, size - (index === marker ? markerHeight(index) : 0))
    item.height = size
    list.remeasureItem(index)
    return true
  }
  const observer = new ResizeObserver(entries => {
    const node = scroller()
    if (!active() || !node) return
    let previous: ReturnType<typeof anchor> | undefined
    const capture = () => { previous ??= anchor(node) }
    for (const entry of entries) recordHeight(entry.target, entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height, capture)
    if (previous) restore(node, previous)
  })
  onCleanup(() => {
    disposed = true
    observer.disconnect()
  })
  return {
    count,
    layout,
    invalidate,
    lastReadPost(readCount: number, bounds: ThreadPostBounds | undefined) {
      const current = view()
      if (!current || !bounds) return null
      const { top, bottom, postMargin } = bounds
      const { cache } = current.sizes
      const last = cache.indexAtOffset(bottom)
      for (let i = last; i >= readCount; i--) {
        const card = current.dom.renderedElement(i)?.firstElementChild?.lastElementChild
        if (!card || !card.isConnected) break
        const cardBottom = cache.getOffset(i) + cache.getSize(i) - postMargin
        if (cardBottom <= top) break
        if (card.tagName === 'ARTICLE' && cardBottom <= bottom + 1) return current.list.getItemAt(i)?.id ?? null
      }
      return null
    },
    measureRow(element: HTMLElement) {
      const node = scroller()
      if (!node) return
      const previous = anchor(node)
      if (recordHeight(element, element.getBoundingClientRect().height)) restore(node, previous)
    },
    observe(element: HTMLElement) {
      observer.observe(element, { box: 'border-box' })
      onCleanup(() => observer.unobserve(element))
    },
    jumpTo(id: string) {
      const node = scroller()
      const index = view()?.list.getIndexById(id) ?? -1
      if (!node || index < 0) return
      const y = cardTop(index) - inset(node) - 4
      view()?.list.scrollToIndex(index, 'start')
      node.scrollTop = y
    },
    jumpToUnread(id: string) {
      const current = view()
      if (!current) return false
      const node = current.dom.viewport
      const index = current.list.getIndexById(id)
      if (index < 0) return false
      const { cache } = current.sizes
      const offset = cache.getOffset(index) - inset(node)
      const end = node.scrollHeight - node.clientHeight
      let target = offset - 4
      if (target > end) {
        const { top, bottom } = threadVisibleBounds(node)
        target = Math.min(end, offset + cache.getSize(index) - (bottom - top))
      }
      if (target <= node.scrollTop + 1) return false
      node.scrollTop = target
      return true
    },
  }
}
