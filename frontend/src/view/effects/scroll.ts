export function scrollToPost(postNum: number) {
  const el = document.getElementById(`post-${postNum}`)
  if (!el) return
  const scroller = el.closest<HTMLElement>('[data-thread-scroll]')
  if (scroller) {
    const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    const inset = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0
    scroller.scrollTo(0, scroller.scrollTop + top - inset - 4)
    return
  }
  const header = [...document.querySelectorAll<HTMLElement>('.desktop-top, .mobile-top')].find((h) => h.offsetHeight > 0)
  el.style.scrollMarginTop = `${(header?.offsetHeight ?? 0) + 4}px`
  el.scrollIntoView({ block: 'start' })
}

export function threadVisibleBounds(scroller: HTMLElement) {
  const bounds = scroller.getBoundingClientRect()
  const style = getComputedStyle(scroller)
  return {
    top: bounds.top + (Number.parseFloat(style.scrollPaddingTop) || 0),
    bottom: bounds.bottom - (Number.parseFloat(style.scrollPaddingBottom) || 0),
  }
}

export function firstVisibleThreadPost(scroller: HTMLElement | undefined) {
  if (!scroller) return
  const { top, bottom } = threadVisibleBounds(scroller)
  let element: HTMLElement | undefined
  let firstTop = Infinity
  for (const post of scroller.querySelectorAll<HTMLElement>('article[data-post]')) {
    const rect = post.getBoundingClientRect()
    if (rect.bottom > top && rect.top < bottom && rect.top < firstTop) {
      element = post
      firstTop = rect.top
    }
  }
  if (element) return { element, number: Number(element.id.slice('post-'.length)), top }
}

export function threadSearchOffsetsAbove(post: HTMLElement, top: number) {
  const text = post.querySelector<HTMLElement>('.post-text')
  const bodyTop = text?.scrollTop ? Math.max(top, text.getBoundingClientRect().top) : top
  const above = new Set<number>()
  const below = new Set<number>()
  for (const mark of post.querySelectorAll<HTMLElement>('mark[data-search-start]')) {
    const start = Number(mark.dataset.searchStart)
    const cutoff = text?.contains(mark) ? bodyTop : top
    if ([...mark.getClientRects()].some((rect) => rect.bottom > cutoff)) below.add(start)
    else above.add(start)
  }
  for (const start of below) above.delete(start)
  return above
}

export function scrollToThreadMatch(
  scroller: HTMLElement | undefined,
  postNum: number,
  measureRow: (element: HTMLElement) => void,
) {
  if (!scroller) return false
  const mark = scroller.querySelector(`#post-${postNum} mark[data-search-active]`)
  if (!mark) return false
  const row = mark.closest('article')?.parentElement
  if (row) measureRow(row)
  if (!mark.isConnected) return false
  const strip = mark.closest<HTMLElement>('[data-media-row]')
  if (strip) {
    const bounds = strip.getBoundingClientRect()
    const rect = mark.getBoundingClientRect()
    if (rect.left < bounds.left || rect.right > bounds.right) strip.scrollLeft += (rect.left + rect.right - bounds.left - bounds.right) / 2
  }
  const text = mark.closest<HTMLElement>('.post-text')
  const centreIfClipped = (node: HTMLElement, top: number, bottom: number) => {
    const rect = mark.getClientRects()[0]
    if (rect && (rect.top < top || rect.bottom > bottom)) {
      node.scrollTop += (rect.top + rect.bottom - top - bottom) / 2
    }
  }
  if (text && text.scrollHeight > text.clientHeight) {
    const bounds = text.getBoundingClientRect()
    centreIfClipped(text, bounds.top, bounds.bottom)
  }
  const { top, bottom } = threadVisibleBounds(scroller)
  centreIfClipped(scroller, top + 4, bottom - 4)
  return true
}
