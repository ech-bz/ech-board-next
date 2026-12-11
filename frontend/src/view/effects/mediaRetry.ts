import { createEffect, createSignal, onCleanup, type Accessor } from 'solid-js'
import type { RelayEndpoint } from '../../model/content/url'

const RETRY_MIN_DELAY = 250
const RETRY_MAX_DELAY = 5_000
const LOAD_TIMEOUT = 3_000

function retryDelay(attempt: number): number {
  return Math.min(RETRY_MIN_DELAY * 2 ** Math.min(attempt - 1, 5), RETRY_MAX_DELAY)
}

function bust(url: string, attempt: number): string {
  const parsed = new URL(url)
  parsed.searchParams.set('retry', String(attempt))
  return parsed.toString()
}

type Media = HTMLImageElement | HTMLMediaElement

function nearby(element: Media): boolean {
  const rect = element.getBoundingClientRect()
  return rect.bottom > -window.innerHeight && rect.top < window.innerHeight * 2
}

function pending(media: Media): boolean {
  const lazy = (media as HTMLImageElement).loading === 'lazy'
  return !lazy || nearby(media)
}

export function createMediaRetry(
  source: Accessor<string | undefined>,
  relay: RelayEndpoint | undefined,
  element?: () => Media | undefined,
) {
  const [url, setUrl] = createSignal(source())
  let attempt = 0
  let busy = false
  let timer: number | null = null

  const stop = () => {
    if (timer === null) return
    window.clearTimeout(timer)
    timer = null
  }

  createEffect(() => {
    setUrl(source())
    attempt = 0
  })

  const onLoad = () => {
    stop()
    const current = url()
    if (current) relay?.report(current, true)
  }

  const retry = async (): Promise<boolean> => {
    if (busy) return true
    const current = url()
    if (!current) return false
    busy = true
    stop()
    try {
      attempt += 1
      relay?.report(current, false)
      await new Promise((resolve) => window.setTimeout(resolve, retryDelay(attempt)))
      const next = source() ?? ''
      setUrl(next && next !== current ? next : bust(current, attempt))
      return true
    } finally {
      busy = false
    }
  }

  function watch() {
    stop()
    if (!element || !url()) return
    timer = window.setTimeout(() => {
      timer = null
      const media = element()
      if (media && !pending(media)) {
        watch()
        return
      }
      void retry()
    }, LOAD_TIMEOUT)
  }

  createEffect(() => {
    url()
    watch()
  })

  onCleanup(stop)

  return { url, onLoad, retry }
}
