import { batch, createEffect, createSignal, on, type Accessor } from 'solid-js'

type SeekPointerEvent = PointerEvent & { currentTarget: HTMLElement }

export function setAudioPosition(audio: HTMLAudioElement, position: number, durationMs?: number | null): boolean {
  const ready = audio.readyState >= audio.HAVE_METADATA
  const duration = ready ? audio.duration : (durationMs ?? 0) / 1000
  if (!Number.isFinite(duration) || duration <= 0) return false
  audio.currentTime = duration * position
  return ready
}

function pointerPosition(event: SeekPointerEvent) {
  const { left, width } = event.currentTarget.getBoundingClientRect()
  return Math.min(1, Math.max(0, (event.clientX - left) / width))
}

export function createAudioSeek(source: Accessor<string | undefined>, canSeek: Accessor<boolean>, seek: (position: number) => void) {
  const [preview, setPreview] = createSignal<number>()
  let pointerId: number | undefined
  const reset = () => {
    pointerId = undefined
    setPreview(undefined)
  }
  createEffect(on([source, canSeek], reset))

  const cancel = (event: PointerEvent) => {
    if (event.pointerId === pointerId) reset()
  }

  return {
    preview,
    onPointerDown(event: SeekPointerEvent) {
      if (!canSeek() || pointerId !== undefined || !event.isPrimary || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      pointerId = event.pointerId
      setPreview(pointerPosition(event))
    },
    onPointerMove(event: SeekPointerEvent) {
      if (event.pointerId === pointerId) setPreview(pointerPosition(event))
    },
    onPointerUp(event: SeekPointerEvent) {
      if (event.pointerId !== pointerId) return
      batch(() => {
        if (canSeek()) seek(pointerPosition(event))
        reset()
      })
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
  }
}
