import { keccak_256 } from '@noble/hashes/sha3'
import { setEndpointResolver } from '../../../model/content/url'
import { unsNetwork } from '../../../model/content/uns'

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

const PROBE_TIMEOUT = 2_500

type ResolvedHost = {
  addresses: readonly string[]
  addr(): string
}

const cache = new Map<string, ResolvedHost>()

function parse(relayUrl: string): URL | null {
  try {
    return new URL(relayUrl)
  } catch {
    return null
  }
}

export function endpointOf(relayUrl: string): string {
  const parsed = parse(relayUrl)
  if (!parsed || !unsNetwork(parsed.host)) return relayUrl
  const resolved = cache.get(parsed.host)
  if (!resolved) return relayUrl
  parsed.hostname = resolved.addr()
  return parsed.toString()
}

function endpointFor(relayUrl: string, hash: string): string {
  const parsed = parse(relayUrl)
  if (!parsed || !unsNetwork(parsed.host)) return relayUrl
  const resolved = cache.get(parsed.host)
  if (!resolved) return relayUrl
  const index = Number.parseInt(hash.slice(0, 8), 16)
  parsed.hostname = resolved.addresses[Number.isFinite(index) ? index % resolved.addresses.length : 0]!
  return parsed.toString()
}

setEndpointResolver(endpointFor)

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

function createResolved(addresses: readonly string[]): ResolvedHost {
  return {
    addresses,
    addr: () => addresses[Math.floor(Math.random() * addresses.length)]!,
  }
}

function apiRoot(relayUrl: string, address: string): string {
  const parsed = parse(relayUrl)
  if (!parsed) return relayUrl
  parsed.hostname = address
  const path = parsed.pathname.replace(/\/$/, '')
  parsed.pathname = path.endsWith('/api') ? `${path}/root` : `${path}/api/root`
  return parsed.toString()
}

async function probe(relayUrl: string, address: string): Promise<boolean> {
  try {
    const response = await fetch(apiRoot(relayUrl, address), { signal: AbortSignal.timeout(PROBE_TIMEOUT) })
    return response.ok
  } catch {
    return false
  }
}

export async function preloadEndpoint(relayUrl: string): Promise<void> {
  const parsed = parse(relayUrl)
  if (!parsed) return
  const network = unsNetwork(parsed.host)
  if (!network) return
  if (network === 'solana' || network === 'sonic') throw new Error(`resolve ${parsed.host}: ${network} is not supported`)
  if (cache.has(parsed.host)) return
  const addresses = await resolveAddresses(parsed.host, network)
  let usable = addresses
  if (addresses.length > 1) {
    const reachable = await Promise.all(addresses.map((address) => probe(relayUrl, address)))
    const alive = addresses.filter((_, index) => reachable[index])
    if (alive.length) usable = alive
  }
  cache.set(parsed.host, createResolved(usable))
}

export async function relayEndpoint(relayUrl: string): Promise<string> {
  await preloadEndpoint(relayUrl)
  return endpointOf(relayUrl)
}
