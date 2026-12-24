import { createContext, createEffect, createMemo, createSignal, on, Show, useContext, type Accessor, type JSX } from 'solid-js'
import { contentUrl } from '../../model/content/content'
import { mediaText } from '../../model/content/postText'
import type { MediaInfo, MediaReference } from '../../model/entities/media'
import { forumKey } from '../../model/selectors/forum'
import { createMediaRetry } from '../effects/mediaRetry'
import { RetryImage } from './RetryImage'
import { useForumController, useForumModel, useForumQueries } from '../bindings/forum'
import { observeAudioMediaSession } from '../effects/audioMediaSession'
import { observeAudioPlayback } from '../effects/audioPlayback'
import { useI18n } from '../i18n'
import { PauseIcon } from '../icons/PauseIcon'
import { PlayIcon } from '../icons/PlayIcon'
import { XIcon } from '../icons/XIcon'
import { createAudioSeek, setAudioPosition } from '../interactions/audioSeek'
import { MediaStripMeasurements } from '../interactions/mediaStrip'
import { AudioTrackRow, type AudioTrackLabels } from './AudioTrackRow'
import { Capsule } from './Capsule'
import { IconButton } from './IconButton'
import { IncrementalList } from './IncrementalList'
import { MediaVolume } from './MediaVolume'
import { Modal } from './Modal'

const AudioProgressContext = createContext<{
  progress: Accessor<number>
  canSeek: Accessor<boolean>
  waiting: Accessor<boolean>
  seek: (position: number) => void
  seekTrack: (forumId: string, reference: MediaReference, position: number) => boolean
}>()

export function AudioPlayerProvider(props: { children: JSX.Element }) {
  const { postTextLocale } = useI18n()
  const model = useForumModel()
  const controller = useForumController()
  const read = useForumQueries()
  const [element, setElement] = createSignal<HTMLAudioElement>()
  const [progress, setProgress] = createSignal(0)
  const [canSeek, setCanSeek] = createSignal(false)
  const [waiting, setWaiting] = createSignal(false)
  let startPosition: { source: string; position: number; previousUrl?: string } | undefined
  const source = createMemo(() => read.audioTrack()?.fullUrl)
  const playback = createMediaRetry(source, undefined)
  const playing = createMemo(() => !!model.audio?.playing && !read.galleryInterruptsAudio())
  const mediaSessionMetadata = createMemo(() => {
    const track = read.audioTrack()
    if (!track || read.galleryInterruptsAudio()) return undefined
    const { audioTitle, audioArtist } = mediaText(track, postTextLocale().audio)
    return { title: audioTitle, artist: audioArtist, artwork: track.thumbUrl ? [{ src: track.thumbUrl }] : [] }
  })
  const stop = () => controller.setAudioPlaying(false)
  const updateProgress = (audio: HTMLAudioElement) => {
    const { currentTime, duration } = audio
    const seekable = Number.isFinite(duration) && duration > 0
    setCanSeek(seekable)
    setProgress(seekable ? Math.min(1, currentTime / duration) : 0)
  }
  const resetProgress = () => {
    setCanSeek(false)
    setProgress(0)
  }
  const seek = (position: number) => {
    const audio = element()
    if (audio && setAudioPosition(audio, position)) updateProgress(audio)
  }
  const applyStartPosition = (audio: HTMLAudioElement) => {
    const request = startPosition
    const track = read.audioTrack()
    const url = playback.url()
    if (!request || !url || url === request.previousUrl || track?.fullUrl !== request.source || audio.getAttribute('src') !== url) return
    const kind = track.meta?.kind
    if (!setAudioPosition(audio, request.position, kind?.type === 'audio' ? kind.durationMs : undefined)) return
    startPosition = undefined
    updateProgress(audio)
  }
  const seekTrack = (forumId: string, reference: MediaReference, position: number) => {
    const root = forumKey(forumId)
    const track = read.audioMedia(root, reference)
    if (!track) return false
    const previousUrl = source() === track.fullUrl ? undefined : playback.url()
    startPosition = { source: track.fullUrl, position, previousUrl }
    const selected = model.audio
    const current = selected?.forumId === root && selected.postId === reference.postId && selected.hash === reference.hash
    if (!current && !controller.playAudio(root, reference)) {
      startPosition = undefined
      return false
    }
    const audio = element()
    if (audio) applyStartPosition(audio)
    return true
  }
  observeAudioPlayback(element, playback.url, playing, () => model.preferences.audioMuted, () => model.preferences.audioVolume, applyStartPosition, stop, () => playing() && controller.playAdjacentAudio(1))
  observeAudioMediaSession(element, mediaSessionMetadata, playing, read.audioHasAdjacentTracks, controller.setAudioPlaying, controller.playAdjacentAudio)

  createEffect(on(source, (url) => {
    if (startPosition?.source !== url) startPosition = undefined
    resetProgress()
    setWaiting(false)
  }))
  createEffect(() => {
    if (model.audio && (!source() || model.navigation.error)) controller.closeAudio()
  })

  return (
    <AudioProgressContext.Provider value={{ progress, canSeek, waiting, seek, seekTrack }}>
      <audio
        ref={setElement}
        preload="metadata"
        onTimeUpdate={(event) => updateProgress(event.currentTarget)}
        onDurationChange={(event) => updateProgress(event.currentTarget)}
        onLoadedMetadata={(event) => applyStartPosition(event.currentTarget)}
        onEmptied={resetProgress}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onPause={(event) => {
          const audio = event.currentTarget
          if (audio.paused && !audio.ended && !read.galleryInterruptsAudio()) stop()
        }}
        onError={(event) => {
          const element = event.currentTarget as HTMLAudioElement
          void playback.retry().then((retried) => {
            if (!retried && element.error) stop()
          })
        }}
      />
      <Show when={model.dialogs.audioPlaylist} keyed>
        {(target) => <AudioPlaylist forumId={target.forumId} threadId={target.threadId} />}
      </Show>
      {props.children}
    </AudioProgressContext.Provider>
  )
}

export function ThreadAudioBar() {
  const { t, postTextLocale } = useI18n()
  const model = useForumModel()
  const controller = useForumController()
  const read = useForumQueries()
  const labels = createMemo(() => {
    const track = read.audioTrack()
    return track ? mediaText(track, postTextLocale().audio) : undefined
  })
  const playing = () => !!model.audio?.playing && !read.galleryInterruptsAudio()

  return (
    <Show when={labels()}>
      {(text) => (
        <div class="flex min-w-0 basis-full justify-end pb-2.5">
          <Capsule class="relative w-full max-w-[26rem] px-1">
            <div class="grid h-full w-full grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center">
              <div class="flex items-center">
                <IconButton size="md" aria-label={t(playing() ? 'media.pause' : 'media.play')} onClick={() => controller.setAudioPlaying(!playing())}>
                  <Show when={playing()} fallback={<PlayIcon width={18} height={18} />}>
                    <PauseIcon width={18} height={18} />
                  </Show>
                </IconButton>
                <MediaVolume
                  placement="below"
                  volume={model.preferences.audioVolume}
                  muted={model.preferences.audioMuted}
                  onToggle={() => controller.updatePreferences({
                    audioMuted: !model.preferences.audioMuted && model.preferences.audioVolume > 0,
                    audioVolume: model.preferences.audioVolume || 1,
                  })}
                  onVolume={(audioVolume) => controller.updatePreferences({ audioVolume, audioMuted: audioVolume === 0 })}
                />
              </div>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`${text().audioTitle}, ${text().audioArtist}. ${t('media.playlist')}`}
                class="min-w-0 cursor-pointer rounded-adj-md px-2 py-1 text-center focus-visible:outline-2 focus-visible:outline-accent"
                onClick={controller.openAudioPlaylist}
              >
                <span class="block truncate text-lg font-normal leading-tight text-fg">{text().audioTitle}</span>
                <span class="block truncate text-sm font-normal leading-tight text-secondary">{text().audioArtist}</span>
              </button>
              <IconButton size="md" class="justify-self-end" aria-label={t('media.closePlayer')} onClick={controller.closeAudio}>
                <XIcon width={18} height={18} />
              </IconButton>
            </div>
            <AudioSeekBar playing={playing()} />
          </Capsule>
        </div>
      )}
    </Show>
  )
}

function AudioSeekBar(props: { playing: boolean }) {
  const { t } = useI18n()
  const audio = useContext(AudioProgressContext)
  if (!audio) throw new Error('Audio player is missing')
  const read = useForumQueries()
  const { preview, ...pointerHandlers } = createAudioSeek(() => read.audioTrack()?.fullUrl, audio.canSeek, audio.seek)
  const position = () => preview() ?? audio.progress()

  return (
    <div
      class="absolute inset-x-5 top-full -mt-0.5 h-4 cursor-pointer touch-none rounded-adj-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"
      classList={{ 'pointer-events-none': !audio.canSeek() }}
      {...pointerHandlers}
    >
      <div aria-hidden="true" class="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden rounded-full bg-chip">
        <div
          class="h-full origin-left bg-accent"
          classList={{ 'transition-transform duration-[250ms] ease-linear': props.playing && preview() === undefined }}
          style={{ transform: `scaleX(${position()})` }}
        />
      </div>
      <input
        type="range"
        min="0"
        max="1"
        step="any"
        value={position()}
        disabled={!audio.canSeek()}
        aria-label={t('media.progress')}
        class="pointer-events-none absolute inset-0 m-0 size-full opacity-0"
        onInput={(event) => audio.seek(event.currentTarget.valueAsNumber)}
      />
    </div>
  )
}

export function ThreadAudioTrackRow(props: {
  forumId: string
  media: MediaInfo
  labels?: AudioTrackLabels
  action?: JSX.Element
  onStart?: () => void
  horizontalPadding?: boolean
  highlightCurrent?: boolean
}) {
  const { t, postTextLocale } = useI18n()
  const audio = useContext(AudioProgressContext)
  if (!audio) throw new Error('Audio player is missing')
  const measuring = !!useContext(MediaStripMeasurements)
  const model = useForumModel()
  const controller = useForumController()
  const read = useForumQueries()
  const text = createMemo(() => mediaText(props.media, postTextLocale().audio))
  const [failedCover, setFailedCover] = createSignal<string>()
  const active = () => {
    const selected = model.audio
    return selected?.forumId === forumKey(props.forumId) && selected.postId === props.media.postId && selected.hash === props.media.hash
  }
  const playing = () => active() && !!model.audio?.playing && !read.galleryInterruptsAudio()

  return (
    <AudioTrackRow
      title={text().audioTitle}
      artist={text().audioArtist}
      duration={text().duration}
      current={active()}
      highlightCurrent={props.highlightCurrent}
      horizontalPadding={props.horizontalPadding}
      playing={playing()}
      loadingLabel={playing() && audio.waiting() ? t('common.loading') : undefined}
      labels={props.labels}
      action={props.action}
      onToggle={() => {
        if (playing()) controller.setAudioPlaying(false)
        else if (controller.playAudio(props.forumId, props.media)) props.onStart?.()
      }}
      cover={
        <Show when={!measuring && props.media.thumbUrl !== failedCover() && props.media.thumbUrl} keyed>
          {(src) => (
            <RetryImage
              class="absolute inset-0 size-full object-cover"
              src={(relay) => contentUrl(relay, props.media.path, props.media.hash, 'thumbnail')}
              relay={props.media.relay}
              stopOnNotFound
              loadingPlaceholder={null}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              onFinalError={() => setFailedCover(src)}
            />
          )}
        </Show>
      }
      seek={{
        source: props.media.fullUrl,
        progress: () => active() ? audio.progress() : 0,
        seek: (position) => {
          if (audio.seekTrack(props.forumId, props.media, position)) props.onStart?.()
        },
      }}
    />
  )
}

function AudioPlaylist(props: { forumId: string; threadId: string }) {
  const { t } = useI18n()
  const controller = useForumController()
  const read = useForumQueries()
  const tracks = createMemo(() => read.audioPlaylist(props.forumId, props.threadId))

  return (
    <Modal title={t('media.playlist')} onClose={() => controller.closeDialog('audioPlaylist')}>
      <Show when={tracks().length} fallback={<p class="py-4 text-center text-secondary">{t('media.playlistEmpty')}</p>}>
        <div role="list">
          <IncrementalList each={tracks()} revision={0} key={(item) => `${item.postId}:${item.hash}`}>
            {(reference) => (
              <Show when={read.audioMedia(props.forumId, reference())}>
                {(media) => <ThreadAudioTrackRow forumId={props.forumId} media={media()} highlightCurrent />}
              </Show>
            )}
          </IncrementalList>
        </div>
      </Show>
    </Modal>
  )
}
