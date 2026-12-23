import { keccak_256 } from '@noble/hashes/sha3'
import type { RelayEndpoint } from '../../../model/content/url'

type UnsNetwork = 'base' | 'polygon' | 'solana' | 'sonic'

const BASE_TLDS = [
  'amped', 'anyone', 'ask', 'ath', 'bald', 'basenji', 'bay', 'bch', 'benji', 'bitscrunch', 'boomer', 'bunni',
  'caw', 'chip', 'chomp', 'depin', 'digibyte', 'enigma', 'ethermail', 'goblin', 'gotchi', 'her', 'horizen',
  'learn', 'lunar', 'mooncat', 'mumu', 'mycircle', 'npc', 'ohm', 'onchain', 'pendle', 'podcast', 'pokt',
  'privacy', 'propykeys', 'quantum', 'rad', 'smobler', 'south', 'spend', 'u', 'udtest', 'verge', 'xec', 'xyo',
  'zano'
]

const POLYGON_TLDS = [
  '888', 'agent', 'ai4', 'altimist', 'anime', 'arculus', 'austin', 'awaken', 'binanceus', 'bitcoin', 'bitget',
  'blockchain', 'brave', 'calicoin', 'carbon', 'cashme', 'cgai', 'chipper', 'clay', 'coin', 'collect', 'crypto',
  'dao', 'dejay', 'derad', 'dfz', 'digitalfuture', 'doga', 'donut', 'dream', 'dsci', 'emir', 'farms', 'go',
  'graphics', 'gripe', 'grow', 'guide', 'hi', 'hub', 'imtoken', 'kingdom', 'klever', 'kresus', 'kryptic', 'lfg',
  'ltc', 'manga', 'marketer', 'metropolis', 'miku', 'ministry', 'mobix', 'moon', 'nft', 'nibi', 'og', 'openx',
  'pack', 'pastor', 'pbdx', 'pilot', 'pog', 'polygon', 'presearch', 'pudgy', 'pundi', 'raiin', 'realm',
  'secret', 'shiksha', 'stepn', 'super', 'supernova', 'tball', 'tea', 'travel', 'tribe', 'twin', 'ubu',
  'unstoppable', 'vanity', 'wallet', 'web3', 'wifi', 'witg', 'wrkx', 'x', 'xmr', 'xz1', 'yellow', 'zil'
]

const SOLANA_TLDS = [
  'aura', 'bobi', 'demos', 'hegecoin', 'housecoin', 'mery', 'pengu', 'retardio', 'swamp', 'tigershark', 'troll',
  'undeads', 'wif'
]

const SONIC_TLDS = [
  'sonic'
]

const TLDS: Record<string, UnsNetwork> = Object.fromEntries([
  ...BASE_TLDS.map((tld) => [tld, 'base'] as const),
  ...POLYGON_TLDS.map((tld) => [tld, 'polygon'] as const),
  ...SOLANA_TLDS.map((tld) => [tld, 'solana'] as const),
  ...SONIC_TLDS.map((tld) => [tld, 'sonic'] as const),
])

function unsNetwork(host: string): UnsNetwork | null {
  const value = host.toLowerCase()
  const index = value.lastIndexOf('.')
  return index < 0 ? null : TLDS[value.slice(index + 1)] ?? null
}

export function isUnsHost(host: string): boolean {
  return unsNetwork(host) !== null
}

const KEY = 'dns.A'
const SIGNATURE = 'get(string,uint256)'

type EvmNetwork = 'base' | 'polygon'

const NETWORKS: Record<EvmNetwork, { rpcs: string[]; registry: string }> = {
  base: {
    rpcs: [
      'https://mainnet.base.org',
      'https://base-rpc.publicnode.com',
      'https://base.drpc.org',
      'https://1rpc.io/base',
      'https://base.gateway.tenderly.co',
      'https://gateway.tenderly.co/public/base',
      'https://base-pokt.nodies.app',
      'https://base-mainnet.public.blastapi.io',
    ],
    registry: '0xF6c1b83977DE3dEffC476f5048A0a84d3375d498',
  },
  polygon: {
    rpcs: [
      'https://polygon-bor-rpc.publicnode.com',
      'https://polygon.drpc.org',
      'https://1rpc.io/matic',
      'https://polygon.gateway.tenderly.co',
      'https://gateway.tenderly.co/public/polygon',
    ],
    registry: '0xa9a6A3626993D487d2Dbda3173cf58cA1a9D9e9f',
  },
}

const encoder = new TextEncoder()

const cache = new Map<string, readonly string[]>()
const down = new Map<string, number>()
const DOWN_MS = 30_000

function usable(addresses: readonly string[]): readonly string[] {
  const now = Date.now()
  const alive = addresses.filter((address) => (down.get(address) ?? 0) <= now)
  return alive.length > 0 ? alive : addresses
}

function parse(relayUrl: string): URL | null {
  try {
    return new URL(relayUrl)
  } catch {
    return null
  }
}

export class UnsRelayEndpoint implements RelayEndpoint {
  readonly url: string
  private readonly parsed: URL

  private constructor(url: string) {
    this.url = url
    this.parsed = new URL(url)
  }

  static async create(domain: string): Promise<UnsRelayEndpoint> {
    const endpoint = new UnsRelayEndpoint(domain.replace(/\/$/, ''))
    await preloadEndpoint(endpoint.url)
    return endpoint
  }

  endpointOf(): string {
    const addresses = cache.get(this.parsed.host)
    if (!addresses) return this.url
    const alive = usable(addresses)
    return this.withAddress(alive[Math.floor(Math.random() * alive.length)]!)
  }

  endpointFor(hash: string): string {
    const addresses = cache.get(this.parsed.host)
    if (!addresses) return this.url
    const alive = usable(addresses)
    const index = Number.parseInt(hash.slice(0, 8), 16)
    if (!Number.isFinite(index)) return this.withAddress(alive[0]!)
    const preferred = addresses[index % addresses.length]!
    return this.withAddress(alive.includes(preferred) ? preferred : alive[index % alive.length]!)
  }

  origins(): string[] {
    const addresses = cache.get(this.parsed.host)
    if (!addresses) return [this.parsed.origin]
    return addresses.map((address) => new URL(this.withAddress(address)).origin)
  }

  private withAddress(address: string): string {
    const endpoint = new URL(this.parsed)
    endpoint.hostname = address
    return endpoint.toString().replace(/\/$/, '')
  }

  report(address: string, reachable: boolean): void {
    const parsed = parse(address)
    if (!parsed) return
    if (![...cache.values()].some((addresses) => addresses.includes(parsed.hostname))) return
    if (reachable) down.delete(parsed.hostname)
    else down.set(parsed.hostname, Date.now() + DOWN_MS)
  }
}

const hexOf = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
const word = (value: number) => value.toString(16).padStart(64, '0')

function namehash(name: string): string {
  let node: Uint8Array<ArrayBufferLike> = new Uint8Array(32)
  for (const label of name.split('.').reverse()) {
    const input = new Uint8Array(64)
    input.set(node, 0)
    input.set(keccak_256(encoder.encode(label)), 32)
    node = keccak_256(input)
  }
  return hexOf(node)
}

function calldata(name: string): string {
  const bytes = encoder.encode(KEY)
  const selector = hexOf(keccak_256(encoder.encode(SIGNATURE)).slice(0, 4))
  const key = hexOf(bytes).padEnd(Math.ceil(bytes.length / 32) * 64, '0')
  return `0x${selector}${word(0x40)}${namehash(name)}${word(bytes.length)}${key}`
}

function decode(encoded: string): string[] {
  const raw = encoded.startsWith('0x') ? encoded.slice(2) : encoded
  if (!raw) return []
  const words = raw.match(/.{64}/g) ?? []
  const offset = Number.parseInt(words[0] ?? '', 16)
  const length = Number.parseInt(words[offset / 32] ?? '', 16)
  const data = words.slice(offset / 32 + 1).join('').slice(0, length * 2)
  const bytes = (data.match(/.{2}/g) ?? []).map((byte) => Number.parseInt(byte, 16))
  const values: string[] = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)))
  return values.filter((value) => /^\d{1,3}(\.\d{1,3}){3}$/.test(value))
}

async function call(rpc: string, registry: string, data: string): Promise<{ result?: string; error?: unknown }> {
  const response = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: registry, data }, 'latest'] }),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

async function resolveAddresses(host: string, network: EvmNetwork): Promise<string[]> {
  const config = NETWORKS[network]
  const data = calldata(host)
  for (const rpc of config.rpcs) {
    let payload: { result?: string; error?: unknown }
    try {
      payload = await call(rpc, config.registry, data)
    } catch {
      continue
    }
    if (payload.error) continue
    const addresses = decode(payload.result ?? '0x')
    if (addresses.length === 0) throw new Error(`resolve ${host}: no address`)
    return addresses
  }
  throw new Error(`resolve ${host}: no rpc responded`)
}

async function preloadEndpoint(relayUrl: string): Promise<void> {
  const parsed = parse(relayUrl)
  if (!parsed) return
  const network = unsNetwork(parsed.host)
  if (!network) return
  if (network === 'solana' || network === 'sonic') throw new Error(`resolve ${parsed.host}: ${network} is not supported`)
  if (cache.has(parsed.host)) return
  const addresses = await resolveAddresses(parsed.host, network)
  cache.set(parsed.host, addresses)
}
