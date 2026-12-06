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
