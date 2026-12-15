import { batch, createEffect, createSignal, onCleanup, type Accessor } from 'solid-js'

const threshold = 56
const maxDistance = 88

function startsInNestedScroll(target: EventTarget | null, scroller: HTMLElement): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select, [contenteditable]')) return true
  for (let element: Element | null = target; element && element !== scroller; element = element.parentElement) {
    if (element.scrollHeight > element.clientHeight + 1 && /^(auto|scroll)$/.test(getComputedStyle(element).overflowY)) return true
  }
  return false
}

export function createPullToRefresh(scroller: Accessor<HTMLElement | undefined>, enabled: Accessor<boolean>, refresh: () => void) {
  const [distance, setDistance] = createSignal(0)
  const [pulling, setPulling] = createSignal(false)
  const ready = () => distance() >= threshold

  createEffect(() => {
    const node = scroller()
    if (!node || !enabled()) return
    const listeners = new AbortController()
    const { signal } = listeners
    const atTop = () => Math.abs(node.scrollTop) <= 1
    let startTouch: Touch | undefined
    let watching = false
    const reset = () => {
      startTouch = undefined
      batch(() => {
        setPulling(false)
        setDistance(0)
      })
    }
    const start = (event: TouchEvent) => {
      reset()
      if (event.touches.length === 1 && atTop() && !startsInNestedScroll(event.target, node)) startTouch = event.touches[0]
    }
    const move = (event: TouchEvent) => {
      if (!startTouch) return
      const touch = event.touches[0]
      if (event.touches.length !== 1 || touch.identifier !== startTouch.identifier || !atTop()) {
        reset()
        return
      }
      const x = Math.abs(touch.clientX - startTouch.clientX)
      const y = touch.clientY - startTouch.clientY
      if (!pulling()) {
        if (Math.max(x, Math.abs(y)) < 4) return
        if (y <= x) {
          reset()
          return
        }
        setPulling(true)
      }
      if (event.cancelable) event.preventDefault()
      setDistance(Math.min(maxDistance, Math.max(0, y / 2)))
    }
    const end = (event: TouchEvent) => {
      if (pulling() && event.cancelable) event.preventDefault()
      const shouldRefresh = ready() && enabled()
      reset()
      if (shouldRefresh) {
        navigator.vibrate?.(12)
        refresh()
      }
    }
    const watchTop = () => {
      const atStart = atTop()
      if (watching === atStart) return
      watching = atStart
      if (watching) node.addEventListener('touchmove', move, { passive: false, signal })
      else {
        node.removeEventListener('touchmove', move)
        reset()
      }
    }
    node.addEventListener('scroll', watchTop, { passive: true, signal })
    node.addEventListener('touchstart', start, { passive: true, signal })
    node.addEventListener('touchend', end, { signal })
    node.addEventListener('touchcancel', reset, { passive: true, signal })
    watchTop()
    onCleanup(() => {
      listeners.abort()
      reset()
    })
  })

  return { distance, pulling, progress: () => distance() / maxDistance }
}
