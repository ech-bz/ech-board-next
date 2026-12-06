import { createEffect, on, type Accessor } from 'solid-js'

export function followGalleryThumbnail(
  carousel: Accessor<HTMLDivElement | undefined>,
  index: Accessor<number>,
  revision: Accessor<number>,
) {
  let first = true
  createEffect(on([index, revision], () => {
    const strip = carousel()
    const thumb = strip?.querySelector<HTMLButtonElement>('button[aria-current="true"]')
    if (!strip || !thumb) return
    const viewport = strip.getBoundingClientRect()
    const active = thumb.getBoundingClientRect()
    strip.scrollTo({
      left: strip.scrollLeft + active.left - viewport.left + (active.width - viewport.width) / 2,
      behavior: first ? 'auto' : 'smooth',
    })
    first = false
  }))
}
