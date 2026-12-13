import { cva } from 'class-variance-authority'
import { createSignal, Show, useContext, type JSX } from 'solid-js'
import type { PostMediaText, PostTextSpan } from '../../model/content/postText'
import { fromHex } from '../../model/content/hex'
import { contentUrl } from '../../model/content/content'
import type { RelayEndpoint } from '../../model/content/url'
import type { MediaInfo } from '../../model/entities/media'
import type { Post } from '../../model/entities/post'
import { MediaStripMeasurements } from '../interactions/mediaStrip'
import { useEntityActions } from '../entityActions'
import { useI18n } from '../i18n'
import { MusicIcon } from '../icons/MusicIcon'
import { SearchIcon } from '../icons/SearchIcon'
import { XIcon } from '../icons/XIcon'
import type { SourceRect } from './Gallery/context'
import { DropdownMenu, type MenuItem } from './Menu/DropdownMenu'
import { RetryImage } from './RetryImage'

const mediaCardVariants = cva(
  'group relative flex-none h-media w-media overflow-hidden rounded-adj-md max-[899px]:h-media-mobile max-[899px]:w-media-mobile',
  {
    variants: {
      banned: {
        true: 'cursor-default',
        false: 'cursor-pointer',
      },
      borderedUnbanned: {
        true: 'border border-dashed border-secondary',
      },
    },
  },
)

const mediaBannedVariants = cva('absolute inset-0 size-full object-cover')
const mediaThumbBlurVariants = cva('absolute inset-0 size-full scale-[1.15] object-cover blur-[28px]')
const mediaThumbVariants = cva('absolute inset-0 m-auto h-auto w-auto max-h-full max-w-full')
const mediaBadgeVariants = cva('pointer-events-none absolute right-1.25 top-1.25 rounded-adj-sm bg-shade px-1.5 py-0.5 text-xs leading-snug text-scrim-fg [font-variant-numeric:tabular-nums]')
const mediaModBtnVariants = cva('absolute left-0 top-0 z-control flex size-4 cursor-pointer items-center justify-center bg-shade opacity-70 text-scrim-fg hover:opacity-100')
const mediaInfoVariants = cva('pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-0.5 bg-shade px-2 py-1.5 text-xs leading-snug opacity-100 transition-opacity duration-150 group-hover:opacity-100 [@media(hover:hover)]:opacity-0 [&:has(mark[data-search-active])]:opacity-100 text-scrim-fg')
const mediaAudioThumbVariants = cva('absolute inset-0 flex items-center justify-center bg-shade text-scrim-fg')
const mediaAudioBackdropVariants = cva('pointer-events-none absolute inset-0 flex items-center justify-center opacity-20')
const mediaAudioCoverVariants = cva('size-full object-contain')
const mediaAudioIconVariants = cva('absolute size-26 max-[899px]:size-18')
const mediaAudioInfoVariants = cva('relative flex w-full min-w-0 flex-col items-center gap-1 px-2 py-2 text-center')
const mediaAudioTitleVariants = cva('w-full truncate text-xl leading-tight max-[899px]:text-lg')
const mediaAudioArtistVariants = cva('w-full truncate text-lg leading-tight opacity-75 max-[899px]:text-md')
const mediaPdfLabelVariants = cva('text-base font-bold tracking-wide')
const mediaSearchVariants = cva('absolute right-0 top-0 z-control flex')

export function thumbnailLayoutWidth(item: MediaInfo) {
  const kind = item.meta?.kind
  if (item.banned || kind?.type !== 'image' && kind?.type !== 'video') return undefined
  return `${Math.max(1, Math.round(Math.min(kind.width, 220, kind.width * 220 / kind.height)))}px`
}

export function MediaBox(props: {
  m: MediaInfo
  post: Post
  text: PostMediaText | undefined
  renderText: (span: PostTextSpan | undefined) => JSX.Element
  onOpen: (m: MediaInfo, rect?: SourceRect) => void
}) {
  const { t } = useI18n()
  const actions = useEntityActions()
  const [failedThumbnail, setFailedThumbnail] = createSignal<string>()
  const audioNote = () => <MusicIcon class={mediaAudioIconVariants()} />
  const kind = () => props.m.meta?.kind
  const isVideo = () => kind()?.type === 'video'
  const isAudio = () => kind()?.type === 'audio'
  const thumbnailFailed = () => props.m.thumbUrl !== undefined && failedThumbnail() === props.m.thumbUrl
  const unavailable = () => props.m.banned || !props.m.meta || !isAudio() && thumbnailFailed()
  const isDocument = () => kind()?.type === 'pdf'
  const isGif = () => props.m.meta?.mime === 'image/gif'
  const isImage = () => kind()?.type === 'image'
  const thumbnail = (relay: RelayEndpoint) => contentUrl(relay, props.m.path, props.m.hash, 'thumbnail')
  const thumbnailWidth = () => unavailable() ? undefined : thumbnailLayoutWidth(props.m)
  if (useContext(MediaStripMeasurements)) {
    return <a data-media="" class={mediaCardVariants()} style={{ '--nat-w': thumbnailWidth() }} />
  }
  const searchItems = (): MenuItem[] =>
    isImage() && !unavailable() && !props.m.art
      ? [
        { label: t('media.searchGoogle'), href: `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(props.m.fullUrl)}` },
        { label: t('media.searchYandex'), href: `https://yandex.ru/images/search?rpt=imageview&url=${encodeURIComponent(props.m.fullUrl)}` },
        { label: t('media.searchSaucenao'), href: `https://saucenao.com/search.php?db=999&url=${encodeURIComponent(props.m.fullUrl)}` },
        { label: t('media.searchIqdb'), href: `https://iqdb.org/?url=${encodeURIComponent(props.m.fullUrl)}` },
      ]
      : []
  const banMedia = () => actions.runBanMedia(props.post, props.post.threadId, [fromHex(props.m.hash)])
  const unbanMedia = () => actions.runUnbanMedia(props.post, props.post.threadId, [fromHex(props.m.hash)])
  return (
    <a
      data-media=""
      draggable={false}
      class={mediaCardVariants({ banned: unavailable(), borderedUnbanned: (isVideo() || isGif() || isAudio() || isDocument()) && !unavailable() })}
      href={unavailable() ? undefined : props.m.fullUrl}
      target={isDocument() ? '_blank' : undefined}
      rel={isDocument() ? 'noopener noreferrer' : undefined}
      style={{ '--nat-w': thumbnailWidth() }}
      onClick={(e) => {
        if (unavailable()) {
          e.preventDefault()
          return
        }
        if (isDocument()) return
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()
        props.onOpen(props.m, { left: rect.left, top: rect.top, width: rect.width, height: rect.height })
      }}
    >
      <Show
        when={!unavailable()}
        fallback={<img class={mediaBannedVariants()} src="/static/banned_media.png" alt="" />}
      >
        <Show
          when={!isAudio() && !isDocument()}
          fallback={
            <div class={mediaAudioThumbVariants()}>
              <Show when={isDocument()} fallback={
                <>
                  <div class={mediaAudioBackdropVariants()} aria-hidden="true">
                    <Show
                      when={props.m.thumbUrl && !thumbnailFailed()}
                      fallback={audioNote()}
                    >
                      <RetryImage
                        class={mediaAudioCoverVariants()}
                        src={thumbnail}
                        relay={props.m.relay}
                        loadingPlaceholder={audioNote()}
                        stopOnNotFound
                        alt=""
                        onFinalError={() => setFailedThumbnail(props.m.thumbUrl)}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                      />
                    </Show>
                  </div>
                  <div class={mediaAudioInfoVariants()}>
                    <Show when={props.text?.audioTitle.value}>
                      <span class={mediaAudioTitleVariants()} title={props.text?.audioTitle.value}>
                        {props.renderText(props.text?.audioTitle)}
                      </span>
                    </Show>
                    <Show when={props.text?.audioArtist.value}>
                      <span class={mediaAudioArtistVariants()} title={props.text?.audioArtist.value}>
                        {props.renderText(props.text?.audioArtist)}
                      </span>
                    </Show>
                  </div>
                </>
              }>
                <span class={mediaPdfLabelVariants()}>{props.renderText(props.text?.pdf)}</span>
              </Show>
            </div>
          }
        >
          <RetryImage class={mediaThumbBlurVariants()} loading="lazy" decoding="async" src={thumbnail} relay={props.m.relay} loadingPlaceholder={null} stopOnNotFound alt="" aria-hidden="true" draggable={false} onFinalError={(element) => { element.hidden = true }} />
          <RetryImage
            class={mediaThumbVariants()}
            src={thumbnail}
            relay={props.m.relay}
            loadingPlaceholder={null}
            stopOnNotFound
            alt=""
            onFinalError={() => setFailedThumbnail(props.m.thumbUrl)}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        </Show>
      </Show>
      <Show when={!unavailable() && props.text?.duration.value}>
        <span class={mediaBadgeVariants()}>{props.renderText(props.text?.duration)}</span>
      </Show>
      <Show when={!unavailable() && props.text?.art.value}>
        <span class={mediaBadgeVariants()}>{props.renderText(props.text?.art)}</span>
      </Show>
      <Show when={!unavailable() && searchItems().length > 0}>
        <div class={mediaSearchVariants()}>
          <DropdownMenu
            icon={<SearchIcon width={12} height={12} />}
            ariaLabel={t('media.searchImage')}
            triggerSize="xs"
            triggerShape="square"
            class="bg-shade opacity-70 hover:opacity-100 [&_svg]:text-scrim-fg"
            items={searchItems()}
          />
        </div>
      </Show>
      <Show when={props.post.canBanMedia && !props.m.banned}>
        <button
          type="button"
          class={mediaModBtnVariants()}
          title={t('mod.banMedia')}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            banMedia()
          }}
        >
          <XIcon width={12} height={12} />
        </button>
      </Show>
      <Show when={props.post.canUnbanMedia && props.m.banned}>
        <button
          type="button"
          class={mediaModBtnVariants()}
          title={t('mod.unbanMedia')}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            unbanMedia()
          }}
        >
          {props.renderText(props.text?.unban)}
        </button>
      </Show>
      <Show when={!unavailable()}>
        <div class={mediaInfoVariants()}>
          <span>{props.renderText(props.text?.format)}</span>
          <span>{props.renderText(props.text?.size)}</span>
        </div>
      </Show>
    </a>
  )
}
