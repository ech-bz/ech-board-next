import { createEffect, createSignal, on, onCleanup, type Accessor } from 'solid-js'
import { threadVisibleBounds } from './scroll'

const estimatedHeight = 160
const emptyIds: readonly string[] = []

interface ObservedPost {
  id: string
  size?: number
}

class PostHeights {
  private readonly sums = [0]

  get length() { return this.sums.length - 1 }

  before(index: number) {
    let height = 0
    for (let i = index; i > 0; i -= i & -i) height += this.sums[i]
    return height
  }

  append(height: number) {
    const i = this.sums.length
    this.sums.push(height + this.before(i - 1) - this.before(i - (i & -i)))
  }

  change(index: number, delta: number) {
    for (let i = index + 1; i < this.sums.length; i += i & -i) this.sums[i] += delta
  }

  at(offset: number) {
    let index = 0
    let step = 2 ** Math.floor(Math.log2(this.sums.length))
    for (; step >= 1; step /= 2) {
      const next = index + step
      if (next <= this.length && this.sums[next] <= offset) {
        offset -= this.sums[next]
        index = next
      }
    }
    return Math.min(index, Math.max(0, this.length - 1))
  }
}

function markerHeight(index: number) {
  return index === 0 ? 26 : 18
}

export function createThreadWindow(
  ids: Accessor<readonly string[]>,
  revision: Accessor<number>,
  markerIndex: Accessor<number | null>,
  positionOf: (id: string) => number,
  scroller: Accessor<HTMLElement | undefined>,
  column: Accessor<HTMLElement | undefined>,
  canPinBottom: () => boolean,
) {
  const [layout, setLayout] = createSignal({ ids: emptyIds, top: 0, bottom: 0, markerId: null as string | null, firstMarker: false })
  const measured = new Map<string, number>()
  const observed = new Map<Element, ObservedPost>()
  let source = emptyIds
  let heights = new PostHeights()
  let revisionSeen: number | undefined
  let marker: number | null = null
  let from = 0
  let to = 0
  let origin = 0
  let rendered = layout()
  let pendingScroll: number | null = null

  const position = (id: string) => {
    const index = positionOf(id)
    return index >= 0 && source[index] === id ? index : -1
  }
  const postTop = (index: number) => heights.before(index) + (index === marker ? markerHeight(index) : 0)

  const viewportOffset = (node: HTMLElement) => {
    const content = column()
    const inset = Number.parseFloat(getComputedStyle(node).scrollPaddingTop) || 0
    const padding = content ? Number.parseFloat(getComputedStyle(content).paddingTop) || 0 : 0
    return inset - padding
  }

  const anchorAt = (node: HTMLElement, y: number) => {
    const offset = y - origin + viewportOffset(node)
    const index = heights.at(offset)
    const id = rendered.ids[index - from]
    for (const [row, post] of observed) {
      if (post.id !== id) continue
      const card = row.lastElementChild
      const gap = card ? Math.max(0, row.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom) : 0
      return { index: heights.at(offset + gap), offset, gap }
    }
    return { index, offset, gap: 0 }
  }

  const publish = (y: number, replace = false, reposition = false) => {
    const node = scroller()
    if (!node) return
    if (y <= 0) origin = 0
    const length = heights.length
    const visible = node.clientHeight || 600
    const overscan = Math.max(600, visible * 1.5)
    const relativeY = y - origin
    const total = heights.before(length)
    let start = from
    let end = to
    const canExtendTop = start > 0 && heights.before(start - 1) + origin >= 0
    if (reposition || replace || end === 0 ||
      canExtendTop && heights.before(start) > relativeY - overscan / 2 ||
      end < length && heights.before(end) < relativeY + visible + overscan / 2) {
      start = length ? heights.at(Math.max(0, relativeY - overscan)) : 0
      end = length ? heights.at(relativeY + visible + overscan) + 1 : 0
    }
    let clearOrigin = false
    if (origin < 0 && heights.before(start) + origin < 0) {
      const candidate = heights.at(-origin)
      const firstWithRoom = heights.before(candidate) + origin >= 0 ? candidate : candidate + 1
      if (firstWithRoom <= heights.at(relativeY + viewportOffset(node))) start = firstWithRoom
      else clearOrigin = true
    } else if (origin > 0 && start === 0 && relativeY + viewportOffset(node) <= 0) {
      clearOrigin = true
    }
    if (clearOrigin) {
      y = Math.max(0, relativeY)
      origin = 0
      reposition = true
    }
    const next = {
      ids: replace || start !== from || end !== to ? source.slice(start, end) : rendered.ids,
      top: heights.before(start) + origin,
      bottom: total - heights.before(end),
      markerId: marker === null ? null : source[marker],
      firstMarker: marker === 0,
    }
    from = start
    to = end
    if (next.ids !== rendered.ids || next.top !== rendered.top || next.bottom !== rendered.bottom
      || next.markerId !== rendered.markerId || next.firstMarker !== rendered.firstMarker) {
      rendered = next
      setLayout(next)
    }
    if (reposition) pendingScroll = y
  }

  const atBottom = (node: HTMLElement, y: number) => y > 0 && y >= node.scrollHeight - node.clientHeight - 0.5

  const applyScroll = (pinBottom = false) => {
    const node = scroller()
    if (!node) return
    const y = pinBottom ? node.scrollHeight - node.clientHeight : pendingScroll
    pendingScroll = null
    if (y !== null && Math.abs(y - node.scrollTop) > 0.5) node.scrollTop = y
  }

  const update = () => {
    const node = scroller()
    if (!node || pendingScroll !== null) return
    const y = node.scrollTop
    const pinBottom = canPinBottom() && to < heights.length && atBottom(node, y)
    publish(y)
    applyScroll(pinBottom && to === heights.length)
  }

  const recordHeight = (element: Element, size: number) => {
    const post = observed.get(element)
    if (!post) return false
    post.size = size
    const index = position(post.id)
    if (index < 0) return false
    const height = size - (index === marker ? markerHeight(index) : 0)
    if (height <= 0) return false
    const delta = height - (measured.get(post.id) ?? estimatedHeight)
    measured.set(post.id, height)
    if (!delta) return false
    heights.change(index, delta)
    return true
  }

  const observer = new ResizeObserver((entries) => {
    const node = scroller()
    if (!node) return
    const y = node.scrollTop
    const anchor = anchorAt(node, y)
    const previous = heights.before(anchor.index)
    const successor = anchor.index + 1
    const previousEnd = heights.before(successor)
    let changed = false
    let growth = 0
    for (const entry of entries) {
      const box = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height
      const size = observed.get(entry.target)?.size
      if (size !== undefined) growth += box - size
      if (recordHeight(entry.target, box)) changed = true
    }
    if (!changed) return
    const edgeBeforeResize = node.scrollHeight - node.clientHeight - growth
    const wasAtBottom = growth > 0 && edgeBeforeResize > 0 && y > 0 && y >= edgeBeforeResize - 0.5
    const pinBottom = canPinBottom() && to === heights.length && (wasAtBottom || atBottom(node, y))
    const compensation = previous - heights.before(anchor.index)
    const nextEnd = heights.before(successor)
    const anchorLeavesViewport = previousEnd - anchor.gap > anchor.offset
      && nextEnd + compensation - anchor.gap <= anchor.offset
    origin += successor < heights.length && anchorLeavesViewport ? previousEnd - nextEnd : compensation
    publish(y)
    applyScroll(pinBottom)
  })

  createEffect(on([ids, () => ids().length, revision, markerIndex, scroller], ([next, length, nextRevision, nextMarker, node]) => {
    const replace = source !== next || revisionSeen !== nextRevision || length < heights.length
    const y = node?.scrollTop ?? 0
    const oldMarker = marker
    const nextMarkerIndex = nextMarker !== null && nextMarker >= 0 && nextMarker < length ? nextMarker : null
    const oldIndex = node && (replace || oldMarker !== nextMarkerIndex) ? anchorAt(node, y).index : -1
    const oldId = rendered.ids[oldIndex - from]
    const oldTop = oldId ? postTop(oldIndex) : 0
    source = next
    revisionSeen = nextRevision
    marker = nextMarkerIndex
    if (replace) heights = new PostHeights()
    else if (oldMarker !== null && marker !== oldMarker) heights.change(oldMarker, -markerHeight(oldMarker))
    for (let index = heights.length; index < length; index++) heights.append(measured.get(next[index]) ?? estimatedHeight)
    if (marker !== null && (replace || marker !== oldMarker)) heights.change(marker, markerHeight(marker))
    const newIndex = oldId ? position(oldId) : -1
    if (newIndex >= 0) origin += oldTop - postTop(newIndex)
    if (!length) origin = 0
    publish(y, replace)
    if (pendingScroll !== null) queueMicrotask(applyScroll)
  }))

  onCleanup(() => observer.disconnect())
  return {
    layout,
    update,
    lastReadPost(readCount: number) {
      const node = scroller()
      if (!node) return null
      const { top, bottom } = threadVisibleBounds(node)
      let index = readCount - 1
      let id: string | null = null
      for (const [row, post] of observed) {
        const next = position(post.id)
        if (next <= index) continue
        const card = row.lastElementChild
        if (card?.tagName !== 'ARTICLE') continue
        const end = card.getBoundingClientRect().bottom
        if (end <= top || end > bottom + 1) continue
        index = next
        id = post.id
      }
      return id
    },
    measureRow(element: HTMLElement) {
      if (recordHeight(element, element.getBoundingClientRect().height)) update()
    },
    observe(id: string, element: HTMLElement) {
      observed.set(element, { id })
      observer.observe(element, { box: 'border-box' })
      onCleanup(() => {
        observer.unobserve(element)
        observed.delete(element)
      })
    },
    jumpTo(id: string) {
      const node = scroller()
      const content = column()
      const index = position(id)
      if (!node || !content || index < 0) return
      const style = getComputedStyle(content)
      const padding = Number.parseFloat(style.paddingTop) || 0
      const inset = Number.parseFloat(getComputedStyle(node).scrollPaddingTop) || 0
      const total = heights.before(heights.length)
      const bottomPadding = Number.parseFloat(style.paddingBottom) || 0
      const edge = Math.max(0, total + padding + bottomPadding - node.clientHeight)
      const top = postTop(index) + padding - inset - 4
      origin = 0
      publish(Math.max(0, Math.min(top, edge)), false, true)
      applyScroll()
    },
  }
}
