import { createEffect, createSignal, onCleanup, untrack, type Accessor } from 'solid-js'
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
  if (element.closest('[data-parked]')) return false
  const rect = element.getClientRects()[0]
  return !!rect && rect.bottom > -window.innerHeight && rect.top < window.innerHeight * 2
}

function pending(media: Media): boolean {
  const lazy = (media as HTMLImageElement).loading === 'lazy'
  return !lazy || nearby(media)
}

async function isNotFound(url: string, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(LOAD_TIMEOUT)]),
    })
    return response.status === 404
  } catch {
    return false
  }
}

export function createMediaRetry(
  source: Accessor<string | undefined>,
  relay: RelayEndpoint | undefined,
  element?: () => Media | undefined,
  options?: { stopOnNotFound: Accessor<boolean | undefined>; onFinalError: () => void },
) {
  const [url, setUrl] = createSignal(source())
  let attempt = 0
  let activeRetry: AbortController | undefined
  let timer: number | null = null

  const stop = () => {
    if (timer === null) return
    window.clearTimeout(timer)
    timer = null
  }

  const cancel = () => {
    stop()
    activeRetry?.abort()
    activeRetry = undefined
  }

  createEffect(() => {
    const next = source()
    if (next === untrack(url)) return
    cancel()
    attempt = 0
    setUrl(next)
  })

  const onLoad = () => {
    cancel()
    const current = url()
    if (current) relay?.report(current, true)
  }

  const retry = async (): Promise<boolean> => {
    if (activeRetry) return true
    const current = url()
    if (!current) {
      options?.onFinalError()
      return false
    }
    const request = new AbortController()
    activeRetry = request
    stop()
    try {
      const missing = options?.stopOnNotFound() && await isNotFound(current, request.signal)
      if (request.signal.aborted) return true
      if (missing) {
        options?.onFinalError()
        return false
      }
      attempt += 1
      relay?.report(current, false)
      await new Promise((resolve) => window.setTimeout(resolve, retryDelay(attempt)))
      if (request.signal.aborted) return true
      const next = source() ?? ''
      setUrl(next && next !== current ? next : bust(current, attempt))
      return true
    } finally {
      if (activeRetry === request) activeRetry = undefined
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

  onCleanup(cancel)

  return { url, onLoad, retry }
}
