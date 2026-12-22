import { createSignal, For, onCleanup, Show } from 'solid-js'
import { downloadMusic, searchMusic, type MusicTrack } from '../../../controller/io/ech/music'
import { formatDuration } from '../../../model/content/postText'
import type { RelayEndpoint } from '../../../model/content/url'
import { describeError } from '../../../model/errors'
import { useErrors } from '../../errors'
import { useI18n } from '../../i18n'
import { Button } from '../Button'
import { Field } from '../Field'
import { Modal } from '../Modal'

export function MusicSearchModal(props: { relay: RelayEndpoint; onAttach: (file: File) => boolean; onClose: () => void }) {
  const { t } = useI18n()
  const { errorMessage } = useErrors()
  const [query, setQuery] = createSignal('')
  const [items, setItems] = createSignal<MusicTrack[]>()
  const [searching, setSearching] = createSignal(false)
  const [downloading, setDownloading] = createSignal<MusicTrack>()
  const [error, setError] = createSignal('')
  let searchRequest: AbortController | undefined
  let downloadRequest: AbortController | undefined

  onCleanup(() => {
    searchRequest?.abort()
    downloadRequest?.abort()
  })

  const search = async () => {
    const text = query().trim()
    if (!text || downloading()) return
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

  const attach = async (track: MusicTrack) => {
    if (downloading()) return
    const request = new AbortController()
    downloadRequest = request
    setDownloading(track)
    setError('')
    try {
      const file = await downloadMusic(props.relay, track, request.signal)
      if (!request.signal.aborted && props.onAttach(file)) props.onClose()
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(describeError(failure)))
    } finally {
      downloadRequest = undefined
      setDownloading(undefined)
    }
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
      <Show when={items()}>
        {(tracks) => (
          <Show when={tracks().length} fallback={<p class="mt-3 text-secondary">{t('music.empty')}</p>}>
            <ul class="mt-3 list-none divide-y divide-separator p-0">
              <For each={tracks()}>
                {(track) => (
                  <li class="flex items-center justify-between gap-2 py-2">
                    <div class="min-w-0">
                      <div class="break-words font-medium">{track.title}</div>
                      <Show when={track.artist}>
                        <div class="break-words text-sm text-secondary">{track.artist}</div>
                      </Show>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                      <span class="text-right text-sm text-secondary tabular-nums" title={track.duration_ms ? undefined : t('music.noDuration')}>
                        {track.duration_ms ? formatDuration(track.duration_ms) : '—'}
                      </span>
                      <Button size="sm" disabled={!!downloading() || !track.duration_ms} onClick={() => void attach(track)}>
                        {t(downloading() === track ? 'music.downloading' : 'music.attach')}
                      </Button>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        )}
      </Show>
    </Modal>
  )
}
