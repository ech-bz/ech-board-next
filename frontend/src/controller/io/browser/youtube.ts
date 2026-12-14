const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com',
])
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const VIDEO_PATH = /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})$/
const CACHE_LIMIT = 128

function parseUrl(href: string) {
  try { return new URL(href) } catch { return undefined }
}

export function youtubeVideoId(href: string): string | undefined {
  const url = parseUrl(href)
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return

  const path = url.pathname.replace(/\/$/, '')
  let id: string | null | undefined
  if (url.hostname === 'youtu.be' || url.hostname === 'www.youtu.be') id = path.slice(1)
  else if (YOUTUBE_HOSTS.has(url.hostname)) {
    id = path === '/watch' ? url.searchParams.get('v') : VIDEO_PATH.exec(path)?.[1]
  }
  if (id && VIDEO_ID.test(id)) return id
}

type YouTubePreview = {
  title?: string
  author?: string
  handle?: string
  provider: string
  thumbnail?: { url: string; width?: number; height?: number }
}

const cache = new Map<string, Promise<YouTubePreview | undefined>>()

function label(value: unknown) {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

function authorHandle(value: unknown) {
  if (typeof value !== 'string') return
  const url = parseUrl(value)
  if (!url || !YOUTUBE_HOSTS.has(url.hostname)) return
  const path = url.pathname.split('/')[1]
  if (path?.startsWith('@')) {
    try { return decodeURIComponent(path) } catch { return path }
  }
}

function dimension(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

async function requestPreview(id: string): Promise<YouTubePreview | undefined> {
  const endpoint = new URL('https://www.youtube.com/oembed')
  endpoint.searchParams.set('format', 'json')
  endpoint.searchParams.set('url', `https://www.youtube.com/watch?v=${id}`)
  const response = await fetch(endpoint, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(5_000),
  })
  if (!response.ok) return
  const data = await response.json() as Record<string, unknown> | null
  if (data?.type !== 'video') return

  const title = label(data.title)
  const author = label(data.author_name)
  const handle = authorHandle(data.author_url)
  const providerUrl = label(data.provider_url)
  const provider = label(data.provider_name) ?? (providerUrl && parseUrl(providerUrl)?.hostname) ?? 'YouTube'
  const thumbnailUrl = label(data.thumbnail_url)
  const thumbnail = thumbnailUrl && /^https:\/\/(?:i\d*\.ytimg\.com|img\.youtube\.com)\//.test(thumbnailUrl)
    ? { url: thumbnailUrl, width: dimension(data.thumbnail_width), height: dimension(data.thumbnail_height) }
    : undefined
  if (title || author || handle || thumbnail) return { title, author, handle, provider, thumbnail }
}

export function loadYouTubePreview(id: string) {
  const cached = cache.get(id)
  if (cached) return cached

  const request = requestPreview(id).catch(() => undefined)
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(id, request)
  return request
}
