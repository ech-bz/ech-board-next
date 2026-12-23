import { Show, type Accessor, type JSX } from 'solid-js'
import { useI18n } from '../i18n'
import { PauseIcon } from '../icons/PauseIcon'
import { PlayIcon } from '../icons/PlayIcon'
import { createAudioSeek } from '../interactions/audioSeek'
import { IconButton } from './IconButton'
import { ProgressRing } from './ProgressRing'

interface TrackSeek {
  source: string
  progress: Accessor<number>
  seek: (position: number) => void
}

export interface AudioTrackLabels {
  title?: JSX.Element
  artist?: JSX.Element
  duration?: JSX.Element
  details?: JSX.Element
}

export function AudioTrackRow(props: {
  title: string
  artist: string
  duration?: string
  cover: JSX.Element
  playing: boolean
  loadingLabel?: string
  disabled?: boolean
  current?: boolean
  highlightCurrent?: boolean
  horizontalPadding?: boolean
  onToggle: () => void
  seek: TrackSeek
  labels?: AudioTrackLabels
  action?: JSX.Element
}) {
  const { t } = useI18n()
  const playbackLabel = () => (props.disabled && props.loadingLabel) || t(props.playing ? 'media.pause' : 'media.play')

  return (
    <div
      role="listitem"
      aria-current={props.current ? 'true' : undefined}
      class="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-2"
      classList={{ 'px-3': props.horizontalPadding !== false, 'bg-active': props.current && props.highlightCurrent }}
    >
      <IconButton
        size="lg"
        shape="rounded"
        class="bg-panel2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        disabled={props.disabled}
        title={playbackLabel()}
        aria-label={`${playbackLabel()} ${props.title}`}
        aria-busy={!!props.loadingLabel}
        onClick={props.onToggle}
      >
        <span class="group/audio-cover relative z-1 grid size-full place-items-center overflow-hidden rounded-adj-md" aria-hidden="true">
          {props.cover}
          <span class="relative grid size-full place-items-center bg-black/45 text-white group-hover/audio-cover:bg-black/60">
            <Show when={props.loadingLabel} fallback={props.playing ? <PauseIcon width={18} height={18} /> : <PlayIcon width={18} height={18} />}>
              <ProgressRing progress={0.25} class="motion-reduce:animate-none" />
            </Show>
          </span>
        </span>
      </IconButton>
      <div class="relative min-w-0">
        <div class="break-words font-medium">{props.labels?.title ?? props.title}</div>
        <Show when={props.artist}>
          <div class="break-words text-sm text-secondary">{props.labels?.artist ?? props.artist}</div>
        </Show>
        <Show when={props.loadingLabel}>
          <span class="sr-only" role="status">{props.loadingLabel}</span>
        </Show>
      </div>
      <div class="flex items-center gap-2">
        <div class="flex flex-col items-end">
          <span class="text-right text-sm text-secondary tabular-nums" title={props.duration ? undefined : t('music.noDuration')}>
            {props.labels?.duration ?? (props.duration || '—')}
          </span>
          {props.labels?.details}
        </div>
        <Show when={props.action}>
          {(action) => <div class="relative z-1">{action()}</div>}
        </Show>
      </div>
      <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 col-start-2 col-end-3 h-0.5 bg-separator">
        <AudioTrackSeek title={props.title} playback={props.seek} disabled={props.disabled} />
      </div>
    </div>
  )
}

function AudioTrackSeek(props: { title: string; playback: TrackSeek; disabled?: boolean }) {
  const { t } = useI18n()
  const { preview, ...pointerHandlers } = createAudioSeek(() => props.playback.source, () => !props.disabled, (position) => props.playback.seek(position))
  const position = () => preview() ?? props.playback.progress()

  return (
    <>
      <div
        aria-hidden="true"
        class="absolute inset-0 origin-left bg-accent"
        style={{ transform: `scaleX(${position()})` }}
      />
      <div
        data-audio-seek=""
        class="absolute inset-x-0 bottom-0 h-2 touch-none rounded-adj-sm after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 hover:after:bg-fg/15 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent pointer-coarse:h-3"
        classList={{ 'pointer-events-auto cursor-pointer': !props.disabled }}
        {...pointerHandlers}
      >
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={position()}
          disabled={props.disabled}
          aria-label={`${t('media.progress')} ${props.title}`}
          class="pointer-events-none absolute inset-0 m-0 size-full opacity-0"
          onInput={(event) => props.playback.seek(event.currentTarget.valueAsNumber)}
        />
      </div>
    </>
  )
}
