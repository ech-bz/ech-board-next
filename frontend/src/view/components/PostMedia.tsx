import { cva } from 'class-variance-authority'
import { createMemo, For, Show, type JSX } from 'solid-js'
import type { PostMediaText, PostTextSpan } from '../../model/content/postText'
import type { MediaInfo } from '../../model/entities/media'
import type { Post } from '../../model/entities/post'
import { createMediaStrip } from '../interactions/mediaStrip'
import type { SourceRect } from './Gallery/context'
import { MediaBox, MediaModerationControls } from './MediaBox'
import { ThreadAudioTrackRow } from './ThreadAudioPlayer'

const mediaWrapVariants = cva('mb-2', {
  variants: { besideText: { true: 'min-[900px]:mb-0 min-[900px]:shrink-0' } },
})
const mediaRowVariants = cva('flex select-none items-center gap-1 overflow-x-auto [overscroll-behavior-x:contain] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', {
  variants: {
    dragging: {
      true: '[&_*]:cursor-grabbing',
    },
  },
})
export const mediaTrackVariants = cva('mt-1.5 h-1 w-full overflow-hidden rounded-adj-sm bg-chip')
const mediaThumbVariants = cva('relative h-1 rounded-adj-sm bg-toggle-track transition-colors duration-150 hover:bg-track before:absolute before:-inset-y-1 before:inset-x-0 before:content-[""]')

export function PostMedia(props: {
  post: Post
  forumId: string
  text: readonly PostMediaText[]
  renderText: (span: PostTextSpan | undefined) => JSX.Element
  onOpen: (media: MediaInfo, rect?: SourceRect) => void
  onAudioStart: () => void
  besideText: boolean
}) {
  const attachments = createMemo(() => {
    const items = props.post.media.map((item, index) => ({ item, index }))
    return {
      other: items.filter(({ item }) => item.meta?.kind.type !== 'audio'),
      audio: items.filter(({ item }) => item.meta?.kind.type === 'audio'),
    }
  })
  return (
    <>
      <Show when={attachments().other.length ? attachments().other : undefined}>
        {(items) => {
          const {
            setMediaEl, mediaDragging, mediaMask, mediaThumbGeom,
            onMediaPointerDown, onMediaPointerMove, onMediaPointerUp,
            onThumbPointerDown, onThumbPointerMove, onThumbPointerUp,
          } = createMediaStrip(props.post)
          return (
            <div class={mediaWrapVariants({ besideText: props.besideText })}>
              <div
                ref={setMediaEl}
                data-media-row=""
                class={mediaRowVariants({ dragging: mediaDragging() })}
                style={{ 'mask-image': mediaMask(), '-webkit-mask-image': mediaMask() }}
                onPointerDown={onMediaPointerDown}
                onPointerMove={onMediaPointerMove}
                onPointerUp={onMediaPointerUp}
                onPointerCancel={onMediaPointerUp}
              >
                <For each={items()}>{({ item, index }) => (
                  <MediaBox m={item} post={props.post} text={props.text[index]} renderText={props.renderText} onOpen={props.onOpen} />
                )}</For>
              </div>
              <Show when={mediaThumbGeom()}>
                {(geom) => (
                  <div class={mediaTrackVariants()}>
                    <div
                      class={mediaThumbVariants()}
                      style={{ width: `${geom().width}px`, transform: `translateX(${geom().x}px)` }}
                      onPointerDown={onThumbPointerDown}
                      onPointerMove={onThumbPointerMove}
                      onPointerUp={onThumbPointerUp}
                      onPointerCancel={onThumbPointerUp}
                    />
                  </div>
                )}
              </Show>
            </div>
          )
        }}
      </Show>
      <Show when={attachments().audio.length}>
        <div class="mb-2 w-96 max-w-full" role="list">
          <For each={attachments().audio}>{({ item, index }) => {
            const text = () => props.text[index]
            return (
              <Show when={!item.banned} fallback={
                <div class="flex py-2" role="listitem">
                  <MediaBox m={item} post={props.post} text={text()} renderText={props.renderText} onOpen={props.onOpen} />
                </div>
              }>
                <ThreadAudioTrackRow
                  forumId={props.forumId}
                  media={item}
                  horizontalPadding={false}
                  onStart={props.onAudioStart}
                  labels={{
                    title: props.renderText(text()?.audioTitle),
                    artist: props.renderText(text()?.audioArtist),
                    duration: text()?.duration.value ? props.renderText(text()?.duration) : undefined,
                    details: (
                      <a
                        href={item.fullUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="relative z-1 whitespace-nowrap rounded-adj-sm text-xs text-secondary hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        {props.renderText(text()?.size)}
                      </a>
                    ),
                  }}
                  action={props.post.canBanMedia && (
                    <MediaModerationControls media={item} post={props.post} class="grid size-6 cursor-pointer place-items-center rounded-adj-sm text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent" />
                  )}
                />
              </Show>
            )
          }}</For>
        </div>
      </Show>
    </>
  )
}
