export type ContentPath = readonly [string] | readonly [string, string] | readonly [string, string, string]

let endpointFor: (relayUrl: string, hash: string) => string = (relayUrl) => relayUrl
let retryEndpoint: (url: string) => string | null = () => null
let reportEndpoint: (url: string, reachable: boolean) => void = () => {}
let probeEndpoint: (url: string) => Promise<boolean> = () => Promise.resolve(true)

export function setEndpointResolver(resolver: (relayUrl: string, hash: string) => string): void {
  endpointFor = resolver
}

export function setEndpointRetry(resolver: (url: string) => string | null): void {
  retryEndpoint = resolver
}

export function setEndpointReport(reporter: (url: string, reachable: boolean) => void): void {
  reportEndpoint = reporter
}

export function setEndpointProbe(probe: (url: string) => Promise<boolean>): void {
  probeEndpoint = probe
}

export function retryContentUrl(url: string): string | null {
  return retryEndpoint(url)
}

export function probeContentUrl(url: string): Promise<boolean> {
  return probeEndpoint(url)
}

export function reportEndpointHealth(url: string, reachable: boolean): void {
  reportEndpoint(url, reachable)
}

export function contentUrl(relayUrl: string, path: ContentPath, hash: string, variant?: 'thumbnail' | 'metadata'): string {
  const clean = hash.replace(/^0x/, '')
  const url = `${endpointFor(relayUrl, clean).replace(/\/$/, '')}/content/${path.map(encodeURIComponent).join('/')}/${clean}`
  return variant ? `${url}?variant=${variant}` : url
}
