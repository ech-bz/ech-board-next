import { createSignal, For, onCleanup, Show } from 'solid-js'
import { downloadMusic, searchMusic, type MusicTrack } from '../../../controller/io/ech/music'
import { formatDuration } from '../../../model/content/postText'
import type { RelayEndpoint } from '../../../model/content/url'
import { describeError } from '../../../model/errors'
import { useForumController } from '../../bindings/forum'
import { useErrors } from '../../errors'
import { useI18n } from '../../i18n'
import { setAudioPosition } from '../../interactions/audioSeek'
import { AudioTrackRow } from '../AudioTrackRow'
import { Button } from '../Button'
import { Field } from '../Field'
import { Modal } from '../Modal'

export function MusicSearchModal(props: { relay: RelayEndpoint; onAttach: (file: File) => boolean; onClose: () => void }) {
  const { t } = useI18n()
  const { errorMessage } = useErrors()
  const controller = useForumController()
  const [query, setQuery] = createSignal('')
  const [items, setItems] = createSignal<MusicTrack[]>()
  const [searching, setSearching] = createSignal(false)
  const [downloading, setDownloading] = createSignal<{ track: MusicTrack; action: 'play' | 'attach' }>()
  const [preview, setPreview] = createSignal<{ track: MusicTrack; file: File; url: string }>()
  const [playing, setPlaying] = createSignal(false)
  const [progress, setProgress] = createSignal(0)
  const [error, setError] = createSignal('')
  let searchRequest: AbortController | undefined
  let downloadRequest: AbortController | undefined
  let audio: HTMLAudioElement | undefined
  let startPosition: number | undefined
  let closed = false

  const updateProgress = (element: HTMLAudioElement) => {
    const seekable = Number.isFinite(element.duration) && element.duration > 0
    setProgress(seekable ? Math.min(1, element.currentTime / element.duration) : 0)
  }
  const applyStartPosition = (element: HTMLAudioElement) => {
    const selected = preview()
    if (startPosition === undefined || !selected || element.getAttribute('src') !== selected.url) return
    if (!setAudioPosition(element, startPosition, selected.track.duration_ms)) return
    startPosition = undefined
    updateProgress(element)
  }
  onCleanup(() => {
    closed = true
    searchRequest?.abort()
    downloadRequest?.abort()
    audio?.pause()
    const current = preview()
    if (current) URL.revokeObjectURL(current.url)
  })

  const search = async () => {
    const text = query().trim()
    if (!text || downloading()) return
    audio?.pause()
    searchRequest?.abort()
    const request = new AbortController()
    searchRequest = request
    setSearching(true)
    setItems(undefined)
    setError('')
    try {
      const tracks = await searchMusic(props.relay, text, request.signal)
      if (!request.signal.aborted) setItems(tracks)
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(describeError(failure)))
    } finally {
      if (searchRequest === request) {
        searchRequest = undefined
        setSearching(false)
      }
    }
  }

  const loadTrack = async (track: MusicTrack, action: 'play' | 'attach') => {
    const current = preview()
    if (current?.track.id === track.id) return current.file
    if (downloadRequest || closed) return
    const request = new AbortController()
    downloadRequest = request
    setDownloading({ track, action })
    setError('')
    try {
      const file = await downloadMusic(props.relay, track, request.signal)
      if (!request.signal.aborted) return file
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(describeError(failure)))
    } finally {
      downloadRequest = undefined
      setDownloading(undefined)
    }
  }

  const togglePlayback = async (track: MusicTrack, position?: number) => {
    const element = audio
    if (!element || downloading()) return
    const current = preview()
    if (current?.track.id === track.id) {
      if (position !== undefined) {
        startPosition = position
        applyStartPosition(element)
        return
      }
      if (!element.paused) {
        element.pause()
        return
      }
    }
    setError('')
    if (current?.track.id !== track.id) {
      element.pause()
      const file = await loadTrack(track, 'play')
      if (!file || closed) return
      const url = URL.createObjectURL(file)
      setProgress(0)
      startPosition = position
      element.src = url
      if (element.readyState === element.HAVE_NOTHING) element.currentTime = 0
      setPlaying(false)
      setPreview({ track, file, url })
      applyStartPosition(element)
      if (current) URL.revokeObjectURL(current.url)
    }
    const source = preview()?.url
    try {
      await element.play()
    } catch (failure) {
      if (closed || preview()?.url !== source) return
      if (failure instanceof DOMException && ['AbortError', 'NotAllowedError'].includes(failure.name)) return
      setError(errorMessage(describeError(failure)))
    }
  }

  const attach = async (track: MusicTrack) => {
    if (downloading()) return
    setError('')
    const file = await loadTrack(track, 'attach')
    if (file && !closed && props.onAttach(file)) props.onClose()
  }

  return (
    <Modal title={t('music.title')} onClose={props.onClose}>
      <form class="flex gap-2" onSubmit={(event) => { event.preventDefault(); void search() }}>
        <Field
          type="search"
          grow="min-w-0"
          aria-label={t('music.query')}
          placeholder={t('music.query')}
          maxLength={200}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <Button type="submit" disabled={!query().trim() || !!downloading()}>{t('music.search')}</Button>
      </form>
      <Show when={searching()}>
        <p class="mt-3 text-secondary" role="status">{t('common.loading')}</p>
      </Show>
      <Show when={error()}>
        <p class="mt-3 break-words text-danger" role="alert">{error()}</p>
      </Show>
      <audio
        ref={(element) => { audio = element }}
        hidden
        preload="metadata"
        onTimeUpdate={(event) => updateProgress(event.currentTarget)}
        onDurationChange={(event) => updateProgress(event.currentTarget)}
        onLoadedMetadata={(event) => applyStartPosition(event.currentTarget)}
        onPlay={() => { controller.setAudioPlaying(false); setPlaying(true) }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <Show when={items()}>
        {(tracks) => (
          <Show when={tracks().length} fallback={<p class="mt-3 text-secondary">{t('music.empty')}</p>}>
            <div class="mt-3" role="list">
              <For each={tracks()}>
                {(track) => {
                  const current = () => preview()?.track.id === track.id
                  const isPlaying = () => playing() && current()
                  const preparing = () => downloading()?.track.id === track.id && downloading()?.action === 'play'
                  const attaching = () => downloading()?.track.id === track.id && downloading()?.action === 'attach'
                  return (
                    <AudioTrackRow
                      title={track.title}
                      artist={track.artist}
                      duration={track.duration_ms ? formatDuration(track.duration_ms) : undefined}
                      current={current()}
                      playing={isPlaying()}
                      loadingLabel={preparing() ? t('music.downloading') : undefined}
                      disabled={!!downloading()}
                      onToggle={() => void togglePlayback(track)}
                      cover={
                        <Show when={track.thumbnail_url} keyed>
                          {(url) => (
                            <img
                              class="invisible absolute inset-0 size-full object-cover"
                              src={url}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onLoad={(event) => { event.currentTarget.classList.toggle('invisible', !event.currentTarget.naturalWidth) }}
                              onError={(event) => { event.currentTarget.classList.add('invisible') }}
                            />
                          )}
                        </Show>
                      }
                      seek={{
                        source: track.id,
                        progress: () => current() ? progress() : 0,
                        seek: (position) => void togglePlayback(track, position),
                      }}
                      action={
                        <Button size="sm" disabled={!!downloading() || !track.duration_ms} onClick={() => void attach(track)}>
                          {t(attaching() ? 'music.downloading' : 'music.attach')}
                        </Button>
                      }
                    />
                  )
                }}
              </For>
            </div>
          </Show>
        )}
      </Show>
    </Modal>
  )
}
