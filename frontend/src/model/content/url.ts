export interface RelayEndpoint {
  readonly url: string
  endpointOf(): string
  endpointFor(hash: string): string
  report(address: string, reachable: boolean): void
}