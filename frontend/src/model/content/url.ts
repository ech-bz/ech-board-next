export type ContentPath = readonly [string] | readonly [string, string] | readonly [string, string, string]

let endpointFor: (relayUrl: string, hash: string) => string = (relayUrl) => relayUrl

export function setEndpointResolver(resolver: (relayUrl: string, hash: string) => string): void {
  endpointFor = resolver
}

export function contentUrl(relayUrl: string, path: ContentPath, hash: string, variant?: 'thumbnail' | 'metadata'): string {
  const clean = hash.replace(/^0x/, '')
  const url = `${endpointFor(relayUrl, clean).replace(/\/$/, '')}/content/${path.map(encodeURIComponent).join('/')}/${clean}`
  return variant ? `${url}?variant=${variant}` : url
}
