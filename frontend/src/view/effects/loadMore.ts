import { onCleanup } from 'solid-js'

export function observeLoadMore(sentinel: HTMLElement, loadMore: () => Promise<void>, root: HTMLElement | null = null) {
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) void loadMore()
  }, { root, rootMargin: '0px 0px 300px' })
  observer.observe(sentinel)
  onCleanup(() => observer.disconnect())
}
