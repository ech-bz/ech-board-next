import type { RelayEndpoint } from '../../../model/content/url'
import { fetchRelay } from './transport'

export interface MusicTrack {
  id: string
  title: string
  artist: string
  album: string | null
  duration_ms: number | null
  thumbnail_url?: string | null
  url: string
}

function musicError(status: number, body: string): Error {
  try {
    const data = JSON.parse(body) as { error?: { message?: unknown } }
    if (typeof data.error?.message === 'string') return new Error(data.error.message)
  } catch { }
  return new Error(`HTTP ${status}`)
}

export async function searchMusic(relay: RelayEndpoint, query: string, signal: AbortSignal): Promise<MusicTrack[]> {
  const params = new URLSearchParams({ q: query })
  const response = await fetchRelay(relay, `/_music/v1/tracks?${params}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  })
  const body = new TextDecoder().decode(response.bytes)
  if (!response.ok) throw musicError(response.status, body)
  const data = JSON.parse(body) as { items?: MusicTrack[] }
  if (!Array.isArray(data.items)) throw new Error('Invalid music search response')
  return data.items
}

export async function downloadMusic(relay: RelayEndpoint, track: MusicTrack, signal: AbortSignal): Promise<File> {
  const response = await fetch(`${relay.endpointOf()}/_music/v1/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ track }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(150_000)]),
  })
  if (!response.ok) throw musicError(response.status, await response.text())
  const mp3 = await response.blob()
  if (!mp3.size || mp3.type !== 'audio/mpeg') throw new Error('Music service returned an invalid MP3')
  const title = [track.artist, track.title].filter(Boolean).join(' - ')
  const filename = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 180).trim() || 'track'
  return new File([mp3], `${filename}.mp3`, { type: 'audio/mpeg' })
}
