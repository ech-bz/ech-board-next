import type { RelayEndpoint } from '../../../model/content/url'

export class IcannRelayEndpoint implements RelayEndpoint {
  readonly url: string

  private constructor(domain: string) {
    this.url = domain.replace(/\/$/, '')
  }

  static async create(domain: string): Promise<IcannRelayEndpoint> {
    return new IcannRelayEndpoint(domain)
  }

  endpointOf(): string {
    return this.url
  }

  endpointFor(_hash: string): string {
    return this.url
  }

  origins(): string[] {
    return [new URL(this.url).origin]
  }

  report(_address: string, _reachable: boolean): void { }
}
