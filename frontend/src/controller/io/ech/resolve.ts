import { keccak_256 } from '@noble/hashes/sha3'
import { setEndpointProbe, setEndpointReport, setEndpointResolver, setEndpointRetry } from '../../../model/content/url'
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

function hostOf(url: string): readonly string[] | null {
  const parsed = parse(url)
  if (!parsed) return null
  for (const addresses of cache.values()) {
    if (addresses.includes(parsed.hostname)) return addresses
  }
  return null
}

function endpointOf(relayUrl: string): string {
  const parsed = parse(relayUrl)
  if (!parsed || !unsNetwork(parsed.host)) return relayUrl
  const addresses = cache.get(parsed.host)
  if (!addresses) return relayUrl
  const alive = usable(addresses)
  parsed.hostname = alive[Math.floor(Math.random() * alive.length)]!
  return parsed.toString()
}

function endpointFor(relayUrl: string, hash: string): string {
  const parsed = parse(relayUrl)
  if (!parsed || !unsNetwork(parsed.host)) return relayUrl
  const addresses = cache.get(parsed.host)
  if (!addresses) return relayUrl
  const alive = usable(addresses)
  const index = Number.parseInt(hash.slice(0, 8), 16)
  parsed.hostname = alive[Number.isFinite(index) ? index % alive.length : 0]!
  return parsed.toString()
}

function poolRetry(url: string): string | null {
  const parsed = parse(url)
  if (!parsed) return null
  const addresses = hostOf(url)
  if (!addresses) return null
  const now = Date.now()
  down.set(parsed.hostname, now + DOWN_MS)
  const alive = addresses.filter((address) => address !== parsed.hostname && (down.get(address) ?? 0) <= now)
  if (alive.length === 0) return null
  parsed.hostname = alive[0]!
  return parsed.toString()
}

export function reportEndpointHealth(url: string, reachable: boolean): void {
  const parsed = parse(url)
  if (!parsed || !hostOf(url)) return
  if (reachable) down.delete(parsed.hostname)
  else down.set(parsed.hostname, Date.now() + DOWN_MS)
}

const TRANSFER_TIMEOUT = 5_000
const RETRY_MIN_DELAY = 250
const RETRY_MAX_DELAY = 5_000

function withTimeout(signal: AbortSignal | null | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function retryDelay(attempt: number): number {
  return Math.min(RETRY_MIN_DELAY * 2 ** Math.min(attempt - 1, 5), RETRY_MAX_DELAY)
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      signal?.removeEventListener('abort', done)
      window.clearTimeout(timer)
      resolve()
    }
    const timer = window.setTimeout(done, ms)
    signal?.addEventListener('abort', done)
  })
}

async function withEndpointRetry<T>(start: () => string, perform: (target: string) => Promise<T>, signal?: AbortSignal | null): Promise<T> {
  let target = start()
  let attempt = 0
  for (;;) {
    try {
      const value = await perform(target)
      reportEndpointHealth(target, true)
      return value
    } catch (error) {
      reportEndpointHealth(target, false)
      if (signal?.aborted) throw error
      const next = poolRetry(target)
      if (next) {
        target = next
        continue
      }
      attempt += 1
      await sleep(retryDelay(attempt), signal)
      if (signal?.aborted) throw error
      target = start()
    }
  }
}

export function retryFetch(url: string, init: RequestInit = {}, timeoutMs = TRANSFER_TIMEOUT): Promise<Response> {
  return withEndpointRetry(() => url, (target) => fetch(target, { ...init, signal: withTimeout(init.signal, timeoutMs) }), init.signal)
}

function uploadRequest(url: string, body: XMLHttpRequestBodyInit, signal?: AbortSignal | null, onProgress?: (loaded: number, total: number) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    let timer: number | null = null
    const clear = () => {
      if (timer === null) return
      window.clearTimeout(timer)
      timer = null
    }
    const reset = () => {
      clear()
      timer = window.setTimeout(() => request.abort(), TRANSFER_TIMEOUT)
    }
    const onAbort = () => request.abort()
    const settle = () => {
      clear()
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort)
    request.open('POST', url)
    request.responseType = 'arraybuffer'
    request.upload.onprogress = (event) => {
      if (onProgress && event.total > 0) onProgress(event.loaded, event.total)
      reset()
    }
    request.upload.onload = reset
    request.onprogress = reset
    request.onreadystatechange = reset
    request.onload = () => {
      settle()
      if (request.status === 0) {
        reject(new Error('upload failed'))
        return
      }
      resolve(new Response(request.response as ArrayBuffer, {
        status: request.status,
        statusText: request.statusText,
        headers: { 'content-type': request.getResponseHeader('content-type') ?? '' },
      }))
    }
    request.onerror = request.onabort = () => {
      settle()
      reject(new Error('upload failed'))
    }
    reset()
    request.send(body)
  })
}

export function uploadRelay(relayUrl: string, path: string, body: XMLHttpRequestBodyInit, signal?: AbortSignal | null, onProgress?: (loaded: number, total: number) => void): Promise<Response> {
  return withEndpointRetry(() => `${endpointOf(relayUrl)}${path}`, (target) => uploadRequest(target, body, signal, onProgress), signal)
}

export function fetchRelay(relayUrl: string, path: string, init?: RequestInit, timeoutMs = TRANSFER_TIMEOUT): Promise<Response> {
  return withEndpointRetry(() => `${endpointOf(relayUrl)}${path}`, (target) => fetch(target, { ...init, signal: withTimeout(init?.signal, timeoutMs) }), init?.signal)
}

async function probeUrl(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TRANSFER_TIMEOUT) })
    void response.body?.cancel()
    return true
  } catch {
    return false
  }
}

setEndpointResolver(endpointFor)
setEndpointRetry(poolRetry)
setEndpointReport(reportEndpointHealth)
setEndpointProbe(probeUrl)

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

export async function preloadEndpoint(relayUrl: string): Promise<void> {
  const parsed = parse(relayUrl)
  if (!parsed) return
  const network = unsNetwork(parsed.host)
  if (!network) return
  if (network === 'solana' || network === 'sonic') throw new Error(`resolve ${parsed.host}: ${network} is not supported`)
  if (cache.has(parsed.host)) return
  const addresses = await resolveAddresses(parsed.host, network)
  cache.set(parsed.host, addresses)
}

export async function relayEndpoint(relayUrl: string): Promise<string> {
  await preloadEndpoint(relayUrl)
  return endpointOf(relayUrl)
}
