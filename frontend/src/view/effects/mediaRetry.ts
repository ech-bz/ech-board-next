import { createEffect, createSignal, type Accessor } from 'solid-js'
import { probeContentUrl, reportEndpointHealth, retryContentUrl } from '../../model/content/url'

const RETRY_MIN_DELAY = 250
const RETRY_MAX_DELAY = 5_000

function retryDelay(attempt: number): number {
  return Math.min(RETRY_MIN_DELAY * 2 ** Math.min(attempt - 1, 5), RETRY_MAX_DELAY)
}

function bust(url: string, attempt: number): string {
  const parsed = new URL(url)
  parsed.searchParams.set('retry', String(attempt))
  return parsed.toString()
}

export function createMediaRetry(source: Accessor<string | undefined>) {
  const [url, setUrl] = createSignal(source())
  let attempt = 0

  createEffect(() => {
    setUrl(source())
    attempt = 0
  })

  const onLoad = () => {
    const current = url()
    if (current) reportEndpointHealth(current, true)
  }

  const retry = async (): Promise<boolean> => {
    const current = url()
    if (!current) return false
    attempt += 1
    const next = retryContentUrl(current)
    if (next) {
      setUrl(next)
      return true
    }
    if (await probeContentUrl(current)) return false
    await new Promise((resolve) => window.setTimeout(resolve, retryDelay(attempt)))
    setUrl(bust(current, attempt))
    return true
  }

  return { url, onLoad, retry }
}
