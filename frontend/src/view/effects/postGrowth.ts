import { createEffect, onCleanup, type Accessor } from 'solid-js'
import type { Post } from '../../model/entities/post'

export function observePostGrowth(post: Accessor<Post>, element: Accessor<HTMLElement | undefined>, tooltip: Accessor<boolean>) {
  const sameBubbles = (a: Post['reactions'], b: Post['reactions']): boolean =>
    a.length === b.length && a.every((item, i) => item.hex === b[i].hex && item.count === b[i].count)
  let shownBubbles = post().reactions
  let shownRefs = post().refs.length
  let shownMedia = post().media.length
  let shownText = post().plain.length
  let growPending = false
  let growScrollY = 0
  let growScroller: HTMLElement | null = null
  const scroller = () => element()?.closest<HTMLElement>('[data-thread-scroll]') ?? null
  createEffect(() => {
    const current = post()
    if (
      !sameBubbles(shownBubbles, current.reactions) ||
      shownRefs !== current.refs.length ||
      shownMedia !== current.media.length ||
      shownText !== current.plain.length
    ) {
      growPending = true
      growScroller = scroller()
      growScrollY = growScroller?.scrollTop ?? window.scrollY
    }
    shownBubbles = current.reactions
    shownRefs = current.refs.length
    shownMedia = current.media.length
    shownText = current.plain.length
  })
  createEffect(() => {
    const node = element()
    if (!node || tooltip()) return
    let primed = false
    let height = 0
    const observer = new ResizeObserver(() => {
      const rect = node.getBoundingClientRect()
      if (!primed) {
        primed = true
        height = rect.height
        return
      }
      const delta = rect.height - height
      height = rect.height
      if (delta === 0 || !growPending) return
      growPending = false
      const container = scroller()
      const y = container?.scrollTop ?? window.scrollY
      if (container !== growScroller || y !== growScrollY) return
      if (delta < 0) {
        const height = container?.clientHeight ?? window.innerHeight
        const scrollHeight = container?.scrollHeight ?? document.documentElement.scrollHeight
        if (y + height >= scrollHeight - 0.5) return
      }
      const viewport = container?.getBoundingClientRect()
      const style = container && getComputedStyle(container)
      const top = (viewport?.top ?? 0) + (style ? Number.parseFloat(style.scrollPaddingTop) || 0 : 0)
      const bottom = (viewport?.bottom ?? window.innerHeight) - (style ? Number.parseFloat(style.scrollPaddingBottom) || 0 : 0)
      const grownTop = rect.bottom - delta
      if (grownTop >= bottom || rect.bottom <= top) return
      const source = container ?? window
      source.scrollBy(0, delta)
    })
    observer.observe(node)
    onCleanup(() => observer.disconnect())
  })
}
