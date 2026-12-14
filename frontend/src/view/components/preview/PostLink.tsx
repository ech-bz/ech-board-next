import { createEffect, createMemo, createResource, createSignal, onCleanup, Show, splitProps, type JSX } from 'solid-js'
import { Portal } from 'solid-js/web'
import { loadYouTubePreview, youtubeVideoId } from '../../../controller/io/browser/youtube'

const HOVER_DELAY = 150
const PREVIEW_WIDTH = 320
const PREVIEW_GAP = 8

type LinkProps = Pick<JSX.AnchorHTMLAttributes<HTMLAnchorElement>, 'class' | 'target' | 'rel' | 'children'> & { href: string }

export function PostLink(props: LinkProps) {
  const videoId = youtubeVideoId(props.href)
  return videoId ? <YouTubePreviewLink {...props} videoId={videoId} /> : <a {...props} />
}

function YouTubePreviewLink(props: LinkProps & { videoId: string }) {
  const [local, link] = splitProps(props, ['videoId'])
  const [viewport, setViewport] = createSignal<{ width: number; height: number }>()
  const [cursor, setCursor] = createSignal({ x: 0, y: 0 })
  const [preview] = createResource(() => viewport() ? local.videoId : undefined, loadYouTubePreview)
  const [card, setCard] = createSignal<HTMLDivElement>()
  const [cardHeight, setCardHeight] = createSignal(0)
  const [thumbnailFailed, setThumbnailFailed] = createSignal(false)
  let timer: number | undefined

  const position = createMemo(() => {
    const bounds = viewport()
    if (!bounds) return
    const width = Math.min(PREVIEW_WIDTH, bounds.width - PREVIEW_GAP * 2)
    const maxHeight = bounds.height - PREVIEW_GAP * 2
    if (width <= 0 || maxHeight <= 0) return
    const height = cardHeight()
    const { x, y } = cursor()
    const right = x + PREVIEW_GAP
    const below = y + PREVIEW_GAP
    const left = right + width <= bounds.width - PREVIEW_GAP ? right : Math.max(PREVIEW_GAP, x - PREVIEW_GAP - width)
    const top = below + height <= bounds.height - PREVIEW_GAP ? below : Math.max(PREVIEW_GAP, y - PREVIEW_GAP - height)
    return { left, top, width, maxHeight }
  })

  const close = () => {
    window.clearTimeout(timer)
    timer = undefined
    setViewport(undefined)
    setCard(undefined)
    setCardHeight(0)
    setThumbnailFailed(false)
  }
  onCleanup(close)

  createEffect(() => {
    const element = card()
    if (!element) return
    const observer = new ResizeObserver(() => setCardHeight(element.offsetHeight))
    observer.observe(element)
    onCleanup(() => observer.disconnect())
  })

  const onPointerOver: JSX.EventHandler<HTMLAnchorElement, PointerEvent> = (event) => {
    if (event.pointerType !== 'mouse' || timer !== undefined || viewport()) return
    const anchor = event.currentTarget
    if (!(event.target instanceof Element) || event.target.closest('a') !== anchor) return

    setCursor({ x: event.clientX, y: event.clientY })
    timer = window.setTimeout(() => {
      timer = undefined
      if (!anchor.isConnected) return
      setViewport({ width: document.documentElement.clientWidth, height: window.innerHeight })
    }, HOVER_DELAY)
  }
  const onPointerMove: JSX.EventHandler<HTMLAnchorElement, PointerEvent> = (event) => {
    if (event.pointerType === 'mouse' && (timer !== undefined || viewport())) {
      setCursor({ x: event.clientX, y: event.clientY })
    }
  }
  const onPointerOut: JSX.EventHandler<HTMLAnchorElement, PointerEvent> = (event) => {
    if (!(event.relatedTarget instanceof Element) || event.relatedTarget.closest('a') !== event.currentTarget) close()
  }

  createEffect(() => {
    if (!viewport()) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    onCleanup(() => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
    })
  })

  return (
    <>
      <a {...link} onPointerOver={onPointerOver} onPointerMove={onPointerMove} onPointerOut={onPointerOut} onPointerDown={close} />
      <Show when={position()}>
        {(pos) => (
          <Show when={preview()}>
            {(data) => (
              <Portal>
                <div
                  ref={setCard}
                  class="pointer-events-none fixed left-0 top-0 z-tooltip flex flex-col gap-1.5 overflow-hidden rounded-adj-lg bg-panel1 px-2.5 py-2 text-fg outline outline-glass2 -outline-offset-[1px] outline-[1px]"
                  classList={{ invisible: cardHeight() === 0 }}
                  style={{ transform: `translate(${pos().left}px, ${pos().top}px)`, width: `${pos().width}px`, 'max-height': `${pos().maxHeight}px` }}
                >
                  <Show when={!thumbnailFailed() && data().thumbnail}>
                    {(thumbnail) => (
                      <img
                        src={thumbnail().url}
                        width={thumbnail().width}
                        height={thumbnail().height}
                        alt=""
                        referrerPolicy="no-referrer"
                        decoding="async"
                        class="block aspect-video w-full rounded-adj-md object-cover"
                        onError={() => setThumbnailFailed(true)}
                      />
                    )}
                  </Show>
                  <div class="flex flex-col gap-1">
                    <Show when={data().title}>
                      {(title) => <div class="line-clamp-2 text-base font-semibold leading-snug [overflow-wrap:anywhere]">{title()}</div>}
                    </Show>
                    <div class="flex min-w-0 items-baseline gap-2 text-xs text-secondary">
                      <div class="min-w-0 flex-1 truncate">
                        {data().author}
                        <Show when={data().handle && data().handle !== data().author}>
                          {(handle) => <span classList={{ 'ml-1.5': !!data().author }}>{handle()}</span>}
                        </Show>
                      </div>
                      <span class="shrink-0">{data().provider}</span>
                    </div>
                  </div>
                </div>
              </Portal>
            )}
          </Show>
        )}
      </Show>
    </>
  )
}
