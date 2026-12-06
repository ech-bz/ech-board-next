import { createEffect, createSignal, onCleanup, type Accessor } from 'solid-js'
import { observeThreadViewport } from './threadViewport'

export interface ViewportObservation {
  y: number
  edge: number
  visible: boolean
}

type ScrollIntent = { target: 'top' | 'bottom'; animated: boolean } | { target: 'post'; number: number; search: boolean }

export function createThreadScroll(
  total: Accessor<number>,
  revision: Accessor<number>,
  hash: Accessor<string>,
  scroller: Accessor<HTMLElement | undefined>,
  content: Accessor<HTMLElement | undefined>,
  scrollToPost: (number: number, search: boolean) => void,
  onViewportChange: () => void,
) {
  const [viewport, setViewport] = createSignal<ViewportObservation>({ y: 0, edge: 0, visible: document.visibilityState === 'visible' })
  let frame = 0
  let intent: ScrollIntent | null = null
  let following = false
  let previousTotal = 0
  let previousRevision = revision()
  let lastFollowAt = 0
  let lastEdge: number | null = null
  let attemptedFrom: number | null = null
  let previousHash = ''

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update)
  }
  const request = (next: ScrollIntent) => {
    intent = next
    attemptedFrom = null
    schedule()
  }
  const stopFollowing = () => {
    intent = null
    following = false
    attemptedFrom = null
  }
  const post = (number: number, search = false) => {
    stopFollowing()
    request({ target: 'post', number, search })
  }
  const update = () => {
    frame = 0
    const node = scroller()
    if (!node) return
    const y = node.scrollTop
    const edge = Math.max(0, node.scrollHeight - node.clientHeight)
    const visible = document.visibilityState === 'visible'
    const grew = lastEdge !== null && edge > lastEdge
    const previous = viewport()
    const wasAtBottom = previous.edge > 0 && previous.y >= previous.edge - 0.5
    const movingUp = y < previous.y - 0.5 && y < edge - 0.5
    lastEdge = edge
    setViewport({ y, edge, visible })
    if (!visible) return
    const bottom = y >= edge - 8
    if (!intent && movingUp) following = false
    if (!intent && bottom && !movingUp) following = true
    if (!intent && following && wasAtBottom && grew && !document.querySelector('[data-tooltip-layer]')) intent = { target: 'bottom', animated: false }
    const next = intent
    if (!next) return
    if (next.target === 'post') {
      if (!previousTotal) return
      intent = null
      scrollToPost(next.number, next.search)
      return
    }
    const target = next.target === 'top' ? 0 : edge
    const delta = target - y
    if (Math.abs(delta) <= 1 || attemptedFrom === y) { intent = null; attemptedFrom = null; return }
    if (!next.animated || Math.abs(delta) > 150) {
      intent = null
      attemptedFrom = null
      node.scrollTo(0, target)
      schedule()
      return
    }
    attemptedFrom = y
    node.scrollTo(0, y + Math.sign(delta) * Math.min(Math.abs(delta), Math.max(6, Math.abs(delta) * 0.25)))
    schedule()
  }
  const yieldScroll = (event: Event) => {
    const target = event.target
    if (target instanceof HTMLElement && (target.matches('input, textarea') || target.isContentEditable)) return
    if (event instanceof KeyboardEvent && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return
    stopFollowing()
  }
  const yieldBar = (event: PointerEvent) => {
    const node = scroller()
    if (node && event.target === node && event.clientX >= node.getBoundingClientRect().left + node.clientWidth) stopFollowing()
  }
  const visibility = () => {
    if (document.visibilityState !== 'visible') lastEdge = null
    schedule()
  }
  createEffect(() => {
    const node = scroller()
    const column = content()
    if (node) observeThreadViewport(node, column, () => !intent && document.visibilityState === 'visible', () => {
      onViewportChange()
      schedule()
    }, schedule)
  })
  window.addEventListener('wheel', yieldScroll, { passive: true })
  window.addEventListener('touchstart', yieldScroll, { passive: true })
  window.addEventListener('keydown', yieldScroll)
  document.addEventListener('pointerdown', yieldBar, { passive: true })
  document.addEventListener('visibilitychange', visibility)
  createEffect(() => {
    const count = total()
    const currentRevision = revision()
    const previous = previousTotal
    const missed = currentRevision !== previousRevision
    previousTotal = count
    previousRevision = currentRevision
    if (previous === 0) {
      following = false
      lastEdge = null
      schedule()
      return
    }
    if (missed) { stopFollowing(); schedule(); return }
    if (count > previous && following && document.visibilityState === 'visible') {
      const now = performance.now()
      request({ target: 'bottom', animated: now - lastFollowAt > 250 })
      lastFollowAt = now
    } else schedule()
  })
  createEffect(() => {
    const current = hash()
    const cleared = previousHash !== '' && !current
    previousHash = current
    const number = Number.parseInt(current.replace(/^#/, ''), 10)
    if (!Number.isFinite(number)) {
      if (cleared) {
        stopFollowing()
        request({ target: 'top', animated: false })
      }
      return
    }
    post(number)
  })
  onCleanup(() => {
    if (frame) cancelAnimationFrame(frame)
    window.removeEventListener('wheel', yieldScroll)
    window.removeEventListener('touchstart', yieldScroll)
    window.removeEventListener('keydown', yieldScroll)
    document.removeEventListener('pointerdown', yieldBar)
    document.removeEventListener('visibilitychange', visibility)
  })
  return {
    viewport,
    post,
    atTop: () => viewport().y <= 1,
    atEnd: () => viewport().y >= viewport().edge - 8,
    up() { stopFollowing(); request({ target: 'top', animated: false }) },
    down() { following = true; request({ target: 'bottom', animated: false }) },
  }
}
