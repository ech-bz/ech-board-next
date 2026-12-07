import { createEffect, createMemo, onCleanup, type Accessor } from 'solid-js'

export function observeAudioMediaSession(
  audio: Accessor<HTMLAudioElement | undefined>,
  metadata: Accessor<MediaMetadataInit | undefined>,
  playing: Accessor<boolean>,
  hasAdjacentTracks: Accessor<boolean>,
  setPlaying: (playing: boolean) => void,
  playAdjacent: (direction: -1 | 1) => void,
) {
  const session = navigator.mediaSession
  if (!session) return

  const active = createMemo(() => metadata() !== undefined)
  const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try {
      session.setActionHandler(action, handler)
    } catch {
      return
    }
    onCleanup(() => session.setActionHandler(action, null))
  }

  createEffect(() => {
    const data = metadata()
    if (typeof MediaMetadata !== 'undefined') session.metadata = data ? new MediaMetadata(data) : null
  })

  createEffect(() => {
    session.playbackState = active() ? (playing() ? 'playing' : 'paused') : 'none'
  })

  createEffect(() => {
    const element = audio()
    if (!active() || !element) return
    setHandler('play', () => setPlaying(true))
    setHandler('pause', () => setPlaying(false))
    setHandler('seekto', ({ seekTime }) => {
      const { duration } = element
      if (seekTime === undefined || !Number.isFinite(seekTime) || !Number.isFinite(duration) || duration <= 0) return
      element.currentTime = Math.min(duration, Math.max(0, seekTime))
    })
  })

  createEffect(() => {
    if (!active() || !hasAdjacentTracks()) return
    setHandler('previoustrack', () => playAdjacent(-1))
    setHandler('nexttrack', () => playAdjacent(1))
  })

  onCleanup(() => {
    session.metadata = null
    session.playbackState = 'none'
  })
}
