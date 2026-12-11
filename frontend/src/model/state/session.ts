import type { RelayEndpoint } from '../content/url'

export interface SessionState {
  master: string
}

export interface RelayDescriptor {
  base: string
  endpoint: RelayEndpoint
  root: Uint8Array
  program: Uint8Array
}
