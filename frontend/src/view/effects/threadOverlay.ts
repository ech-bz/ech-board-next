import { onCleanup } from 'solid-js'

export function threadOverlayFor(anchor: HTMLElement) {
  return anchor.closest('[data-thread-scroll] > [data-post-column]')
    ?.querySelector<HTMLElement>(':scope > [data-thread-overlays]') ?? undefined
}

export function overlayPosition(origin: DOMRect | undefined, left: number, top: number) {
  return origin
    ? { left: left - origin.left, top: top - origin.top }
    : { left: left + window.scrollX, top: top + window.scrollY }
}

export function observeOverlayAnchor(anchor: HTMLElement, onHidden: () => void) {
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) onHidden()
  })
  observer.observe(anchor)
  onCleanup(() => observer.disconnect())
}
