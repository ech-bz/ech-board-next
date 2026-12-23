import { createSignal } from 'solid-js'
import type { RelayEndpoint } from '../../../model/content/url'

const SESSION_PATH = '/_ech_gate/session'
const SESSION_TIMEOUT = 10_000
const TRANSFER_TIMEOUT = 5_000
const BACKGROUND_CHALLENGE_TIMEOUT = 20_000
const CHALLENGE_TIMEOUT = 5 * 60_000

interface Prompt {
  relay: string
  href: string
  interactive: () => boolean
  attach: (frame: HTMLIFrameElement) => void
  cancel: () => void
}

interface Pending {
  prompt: Prompt
  result: Promise<void>
  waiting: number
}

export class RelayAccessError extends Error { }

const pending = new Map<string, Pending>()
const transfers = new Map<string, Promise<boolean>>()
const protectedRelays = new Set<string>()
const verifiedOrigins = new Map<string, RelayEndpoint>()
const [currentPrompt, setPrompt] = createSignal<Prompt>()

export const relayAccessPrompt = currentPrompt

function requestAccess(relay: RelayEndpoint, origin: string): Pending {
  if (!window.isSecureContext) {
    throw new RelayAccessError('Relay access requires a secure page.')
  }
  const id = crypto.randomUUID()
  const challenge = new URL('/_ech_gate/client', origin)
  challenge.searchParams.set('frontend', window.location.origin)
  challenge.searchParams.set('channel', id)
  challenge.searchParams.set('embedded', 'true')
  const [interactive, setInteractive] = createSignal(false)
  let frame: HTMLIFrameElement | undefined
  let backgroundTimer: number | undefined
  let timer: number | undefined
  let resolve!: () => void
  let reject!: (reason: unknown) => void
  const result = new Promise<void>((done, fail) => { resolve = done; reject = fail })

  const stopListening = () => {
    window.removeEventListener('message', receive)
    window.clearTimeout(backgroundTimer)
    window.clearTimeout(timer)
  }
  const finish = () => {
    stopListening()
    if (pending.get(relay.url)?.result === result) {
      pending.delete(relay.url)
      setPrompt(pending.values().next().value?.prompt)
    }
  }
  const fail = (message: string) => {
    finish()
    reject(new RelayAccessError(message))
  }
  const cancel = () => fail('Relay access verification was cancelled.')
  const timeout = () => fail('Relay access verification timed out. Try again.')
  const receive = (event: MessageEvent) => {
    if (!frame?.contentWindow || event.source !== frame.contentWindow) return
    const data = event.data as { channel?: unknown; code?: unknown; status?: unknown } | null
    if (data?.channel !== id) return
    if (data.status === 'interactive' || data.status === 'error') {
      if (!event.origin.startsWith('https://')) return
      if (data.status === 'error') {
        fail('Could not load relay access verification.')
      } else {
        window.clearTimeout(backgroundTimer)
        setInteractive(true)
      }
      return
    }
    if (event.origin !== origin || typeof data.code !== 'string' || !/^[\w-]{32}$/.test(data.code)) return
    stopListening()
    void setSession(origin, data.code)
      .then(() => rememberAccess(relay, origin))
      .then(resolve, reject)
      .finally(finish)
  }
  window.addEventListener('message', receive)

  const attach = (element: HTMLIFrameElement) => {
    frame = element
    window.clearTimeout(backgroundTimer)
    window.clearTimeout(timer)
    backgroundTimer = window.setTimeout(timeout, BACKGROUND_CHALLENGE_TIMEOUT)
    timer = window.setTimeout(timeout, CHALLENGE_TIMEOUT)
  }
  const prompt = { relay: relay.url, href: challenge.href, interactive, attach, cancel }
  const request = { result, waiting: 0, prompt }
  pending.set(relay.url, request)
  setPrompt(pending.values().next().value?.prompt)
  return request
}

function waitForAccess(relay: RelayEndpoint, origin: string, signal?: AbortSignal | null): Promise<void> {
  signal?.throwIfAborted()
  const request = pending.get(relay.url) ?? requestAccess(relay, origin)
  request.waiting++
  return new Promise<void>((resolve, reject) => {
    let active = true
    const finish = () => {
      if (!active) return false
      active = false
      request.waiting--
      signal?.removeEventListener('abort', abort)
      return true
    }
    const abort = () => {
      if (!finish()) return
      reject(signal?.reason)
      if (!request.waiting && pending.get(relay.url) === request) request.prompt.cancel()
    }
    signal?.addEventListener('abort', abort, { once: true })
    void request.result.then(() => {
      if (finish()) resolve()
    }, (error) => {
      if (finish()) reject(error)
    })
  })
}

async function setSession(origin: string, code: string, timeout = SESSION_TIMEOUT): Promise<void> {
  const url = new URL(SESSION_PATH, origin)
  const options = { credentials: 'include', redirect: 'error', signal: AbortSignal.timeout(timeout) } as const
  try {
    const response = await fetch(url, { ...options, method: 'POST', body: new URLSearchParams({ code }) })
    if (response.status !== 204 && response.status !== 403) {
      throw new RelayAccessError('Could not establish a relay access session.')
    }
    const check = await fetch(url, options)
    if (check.status === 204) return
    if (response.status === 403) throw new RelayAccessError('Relay access verification expired. Try again.')
    throw new RelayAccessError('The browser did not accept the relay access cookie.')
  } catch (error) {
    if (error instanceof RelayAccessError) throw error
    throw new RelayAccessError('Could not establish a relay access session.', { cause: error })
  }
}

async function transferSession(relay: RelayEndpoint, target: string): Promise<boolean> {
  const sources = new Set(relay.origins().filter((source) => verifiedOrigins.get(source)?.url === relay.url))
  if (location.protocol === 'https:') sources.add(location.origin)
  sources.delete(target)
  for (const source of sources) {
    try {
      const response = await fetch(new URL(SESSION_PATH, source), {
        method: 'POST',
        credentials: 'include',
        redirect: 'error',
        body: new URLSearchParams({ target }),
        signal: AbortSignal.timeout(TRANSFER_TIMEOUT),
      })
      if (!response.ok) continue
      const code = await response.text()
      if (!/^[\w-]{32}$/.test(code)) continue
      await setSession(target, code, TRANSFER_TIMEOUT)
      verifiedOrigins.set(target, relay)
      return true
    } catch { }
  }
  return false
}

function accessFromPeer(relay: RelayEndpoint, origin: string): Promise<boolean> {
  const running = transfers.get(origin)
  if (running) return running
  const transfer = transferSession(relay, origin).finally(() => transfers.delete(origin))
  transfers.set(origin, transfer)
  return transfer
}

async function rememberAccess(relay: RelayEndpoint, origin: string): Promise<void> {
  verifiedOrigins.set(origin, relay)
  await Promise.all(relay.origins()
    .filter((peer) => !verifiedOrigins.has(peer))
    .map((peer) => accessFromPeer(relay, peer)))
}

export function relayAccessRequired(status: number, header: string | null): boolean {
  return status === 403 && header === 'required'
}

export async function withRelayAccess<T>(
  relay: RelayEndpoint,
  target: string,
  perform: (credentials: boolean) => Promise<T>,
  requiresAccess: (response: T) => boolean,
  signal?: AbortSignal | null,
): Promise<T> {
  const origin = new URL(target).origin
  await transfers.get(origin)
  const included = verifiedOrigins.has(origin)
  signal?.throwIfAborted()
  let response = await perform(included)
  if (!requiresAccess(response)) return response
  protectedRelays.add(relay.url)
  if (!included) {
    signal?.throwIfAborted()
    response = await perform(true)
    if (!requiresAccess(response)) {
      await rememberAccess(relay, origin)
      return response
    }
  }
  verifiedOrigins.delete(origin)
  if (await accessFromPeer(relay, origin)) {
    await rememberAccess(relay, origin)
  } else {
    await waitForAccess(relay, origin, signal)
    if (!verifiedOrigins.has(origin)) {
      throw new RelayAccessError('Could not establish an access session for this relay address.')
    }
  }
  signal?.throwIfAborted()
  const retry = await perform(true)
  if (requiresAccess(retry)) throw new RelayAccessError('The relay did not accept the access session.')
  return retry
}

export function relayIsProtected(relay: RelayEndpoint): boolean {
  return protectedRelays.has(relay.url)
}

export function usesRelayCredentials(target: string): boolean {
  return !!verifiedRelay(target)
}

export function verifiedRelay(target: string): RelayEndpoint | undefined {
  return verifiedOrigins.get(new URL(target, location.href).origin)
}

export function fetchWithRelayAccess(
  relay: RelayEndpoint,
  target: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  return withRelayAccess(
    relay,
    target,
    (credentials) => {
      const timeout = AbortSignal.timeout(timeoutMs)
      const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
      return fetch(target, { ...init, credentials: credentials ? 'include' : init.credentials, signal })
    },
    (response) => relayAccessRequired(response.status, response.headers.get('x-ech-gate')),
    init.signal,
  )
}
