import { createEffect, createSignal, onCleanup, untrack, type Accessor } from 'solid-js'
import { observeThreadViewport } from './threadViewport'

export interface ViewportObservation {
  y: number
  edge: number
  visible: boolean
  total: number
  reloadSequence: number
}

type PostScrollIntent = { target: 'post'; number: number; search: boolean } | { target: 'unread'; id: string }
type ScrollIntent = { target: 'top' | 'bottom'; animated: boolean } | PostScrollIntent

const isAtEnd = (y: number, edge: number) => y >= edge - 8

export function createThreadScroll(
  total: Accessor<number>,
  revision: Accessor<number>,
  hash: Accessor<string>,
  scroller: Accessor<HTMLElement | undefined>,
  content: Accessor<HTMLElement | undefined>,
  active: Accessor<boolean>,
  restoring: Accessor<boolean>,
  scrollToPost: (intent: PostScrollIntent) => void,
) {
  const [viewport, setViewport] = createSignal<ViewportObservation>({ y: 0, edge: 0, visible: false, total: 0, reloadSequence: revision() })
  let frame = 0
  let intent: ScrollIntent | null = null
  let following = false
  let previousTotal = 0
  let previousRevision = revision()
  let lastFollowAt = -Infinity
  let lastEdge: number | null = null
  let attemptedFrom: number | null = null
  let previousHash = ''
  let viewportObserver: ReturnType<typeof observeThreadViewport>

  const canAnchor = () => active() && !intent && document.visibilityState === 'visible'

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(tick)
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
  const stopFollowingAwayFromEnd = (node: HTMLElement) => {
    if (!isAtEnd(node.scrollTop, viewport().edge)) stopFollowing()
  }
  const post = (number: number, search = false) => {
    stopFollowing()
    request({ target: 'post', number, search })
  }
  const tick = () => {
    frame = 0
    const previousY = viewport().y
    update()
    if (viewport().y !== previousY) schedule()
  }
  const update = () => {
    const node = scroller()
    if (!active() || !node) return
    const y = node.scrollTop
    const height = node.clientHeight
    viewportObserver?.recordScroll(y, height)
    const edge = Math.max(0, node.scrollHeight - height)
    const visible = document.visibilityState === 'visible'
    const grew = lastEdge !== null && edge > lastEdge
    const previous = viewport()
    const wasAtBottom = previous.edge > 0 && previous.y >= previous.edge - 0.5
    lastEdge = edge
    setViewport({ y, edge, visible, total: previousTotal, reloadSequence: previousRevision })
    if (!visible) return
    if (!intent) {
      if (isAtEnd(y, edge)) following = true
      else if (y < previous.y - 0.5) following = false
      if (following && grew && previous.visible && wasAtBottom) {
        intent = { target: 'bottom', animated: false }
      }
    }
    const next = intent
    if (!next) return
    if (next.target === 'post' || next.target === 'unread') {
      if (!previousTotal) return
      intent = null
      scrollToPost(next)
      return
    }
    const target = next.target === 'top' ? 0 : edge
    const delta = target - y
    if (delta === 0 || attemptedFrom === y) { intent = null; attemptedFrom = null; return }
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
    if (!following && !intent) return
    const node = scroller()
    if (node) stopFollowingAwayFromEnd(node)
  }
  const yieldBar = (event: PointerEvent) => {
    const node = scroller()
    if (node && event.target === node && event.clientX >= node.getBoundingClientRect().left + node.clientWidth) {
      stopFollowingAwayFromEnd(node)
    }
  }
  const visibility = () => {
    if (document.visibilityState !== 'visible') {
      lastEdge = null
      if (intent?.target === 'bottom') stopFollowing()
      else following = false
    }
    schedule()
  }
  createEffect(() => {
    const node = scroller()
    const column = content()
    viewportObserver = node && observeThreadViewport(node, column, active, canAnchor, schedule)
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
    if (!active()) {
      stopFollowing()
      lastEdge = null
      return
    }
    if (previous === 0) {
      following = false
      lastEdge = null
      schedule()
      return
    }
    if (missed) { stopFollowing(); schedule(); return }
    if (count > previous && following && document.visibilityState === 'visible') {
      const now = performance.now()
      const animated = count - previous === 1 && now - lastFollowAt > 250
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      lastFollowAt = now
      request({ target: 'bottom', animated })
    } else schedule()
  })
  createEffect(() => {
    if (!active()) {
      previousHash = ''
      return
    }
    const current = hash()
    if (previousHash === current) return
    const cleared = previousHash !== '' && !current
    previousHash = current
    if (untrack(restoring)) return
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
    postBounds: () => viewportObserver?.postBounds(viewport().y),
    canAnchor,
    post,
    unread(id: string) { stopFollowing(); request({ target: 'unread', id }) },
    atTop: () => viewport().y <= 1,
    atEnd: () => isAtEnd(viewport().y, viewport().edge),
    up() { stopFollowing(); request({ target: 'top', animated: false }) },
    down() { following = true; request({ target: 'bottom', animated: false }) },
  }
}
