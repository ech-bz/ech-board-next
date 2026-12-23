import { createRenderEffect, on, onCleanup, type Accessor } from 'solid-js'

export function observeAudioPlayback(
  audio: Accessor<HTMLAudioElement | undefined>,
  source: Accessor<string | undefined>,
  playing: Accessor<boolean>,
  muted: Accessor<boolean>,
  volume: Accessor<number>,
  preparePlayback: (element: HTMLAudioElement) => void,
  onStop: () => void,
  onEnded: () => boolean,
) {
  createRenderEffect(() => {
    const element = audio()
    if (!element) return
    element.muted = muted()
    element.volume = volume()
  })

  createRenderEffect(on([audio, source, playing], ([element, url, shouldPlay]) => {
    if (!element) return
    if (url && element.getAttribute('src') !== url) {
      element.src = url
      if (element.readyState === element.HAVE_NOTHING) element.currentTime = 0
    }
    if (!url || !shouldPlay) {
      element.pause()
      if (!url && element.hasAttribute('src')) {
        element.removeAttribute('src')
        element.load()
      }
      return
    }
    let active = true
    const play = () => {
      if (element.error) element.load()
      preparePlayback(element)
      void element.play().catch(() => { if (active) onStop() })
    }
    const ended = () => {
      if (!element.ended) return
      const { duration, seekable } = element
      if (element.muted && seekable.length > 0 && duration < seekable.end(seekable.length - 1)) {
        onStop()
        element.load()
        return
      }
      if (!onEnded()) {
        onStop()
      } else if (source() === url) {
        play()
      }
    }
    element.addEventListener('ended', ended)
    onCleanup(() => {
      active = false
      element.removeEventListener('ended', ended)
    })
    play()
  }))

  onCleanup(() => audio()?.pause())
}
