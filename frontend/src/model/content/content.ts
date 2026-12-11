import type { RelayEndpoint } from './url'

export type ContentPath = readonly [string] | readonly [string, string] | readonly [string, string, string]

export function contentUrl(relay: RelayEndpoint, path: ContentPath, hash: string, variant?: 'thumbnail' | 'metadata'): string {
  const url = `${relay.endpointFor(hash).replace(/\/$/, '')}/content/${path.map(encodeURIComponent).join('/')}/${hash}`
  return variant ? `${url}?variant=${variant}` : url
}
