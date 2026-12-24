import { createSignal } from 'solid-js'
import type { RelayEndpoint } from '../../../model/content/url'

const SESSION_PATH = '/_ech_gate/session'
const SESSION_TIMEOUT = 10_000
const BACKGROUND_CHALLENGE_TIMEOUT = 20_000
const CHALLENGE_TIMEOUT = 5 * 60_000

interface Prompt {
  relay: string
  href: string
  interactive: () => boolean
  connecting: () => boolean
  attach: (frame: HTMLIFrameElement) => void
  cancel: () => void
}

interface Pending {
  prompt: Prompt
  result: Promise<void>
  waiting: number
}

interface Access {
  token: string
  expires: number
}

export class RelayAccessError extends Error { }

const pending = new Map<string, Pending>()
const [currentPrompt, setPrompt] = createSignal<Prompt>()

export const relayAccessPrompt = currentPrompt

function requestAccess(relay: RelayEndpoint, key: string, origin: string): Pending {
  if (!window.isSecureContext) {
    throw new RelayAccessError('Relay access requires a secure page.')
  }
  const id = crypto.randomUUID()
  const challenge = new URL('/_ech_gate/client', origin)
  challenge.searchParams.set('frontend', window.location.origin)
  challenge.searchParams.set('channel', id)
  const [interactive, setInteractive] = createSignal(false)
  const [connecting, setConnecting] = createSignal(false)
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
    if (pending.get(key)?.result === result) {
      pending.delete(key)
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
    if (data.status === 'interactive' || data.status === 'connecting' || data.status === 'error') {
      if (!event.origin.startsWith('https://')) return
      if (data.status === 'error') {
        fail('Could not load relay access verification.')
      } else if (data.status === 'interactive') {
        window.clearTimeout(backgroundTimer)
        setInteractive(true)
      } else {
        setConnecting(true)
        window.clearTimeout(backgroundTimer)
        backgroundTimer = window.setTimeout(timeout, BACKGROUND_CHALLENGE_TIMEOUT)
      }
      return
    }
    if (event.origin !== origin || typeof data.code !== 'string' || !/^[\w-]{32}$/.test(data.code)) return
    setConnecting(true)
    stopListening()
    void redeemAccess(origin, data.code)
      .then((access) => localStorage.setItem(key, JSON.stringify(access)))
      .then(resolve, (error) => reject(error instanceof RelayAccessError ? error
        : new RelayAccessError('Could not establish a relay access session.', { cause: error })))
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
  const prompt = { relay: relay.url, href: challenge.href, interactive, connecting, attach, cancel }
  const request = { result, waiting: 0, prompt }
  pending.set(key, request)
  setPrompt(pending.values().next().value?.prompt)
  return request
}

function waitForAccess(relay: RelayEndpoint, key: string, origin: string, signal?: AbortSignal | null): Promise<void> {
  signal?.throwIfAborted()
  const request = pending.get(key) ?? requestAccess(relay, key, origin)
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
      if (!request.waiting && pending.get(key) === request) request.prompt.cancel()
    }
    signal?.addEventListener('abort', abort, { once: true })
    void request.result.then(() => {
      if (finish()) resolve()
    }, (error) => {
      if (finish()) reject(error)
    })
  })
}

async function redeemAccess(origin: string, code: string): Promise<Access> {
  const response = await fetch(new URL(SESSION_PATH, origin), {
    method: 'POST',
    body: new URLSearchParams({ code }),
    redirect: 'error',
    signal: AbortSignal.timeout(SESSION_TIMEOUT),
  })
  if (!response.ok) throw new RelayAccessError('Could not establish a relay access session.')
  const access = await response.json() as Access
  if (typeof access.token !== 'string' || !(access.expires > Date.now() / 1000)) {
    throw new RelayAccessError('Invalid relay access token.')
  }
  return access
}

function readAccess(key: string): Access | undefined {
  try {
    const access = JSON.parse(localStorage.getItem(key) ?? 'null') as Access | null
    if (access && typeof access.token === 'string' && access.expires > Date.now() / 1000) return access
  } catch { }
}

export async function withRelayAccess<T extends { accessRequired?: boolean }>(
  relay: RelayEndpoint,
  identity: string,
  target: string,
  perform: (authorization?: string) => Promise<T>,
  signal?: AbortSignal | null,
): Promise<T> {
  const key = `ech.gate.submit:${relay.url}:${identity}`
  const previous = readAccess(key)
  signal?.throwIfAborted()
  const response = await perform(previous && `EchGate ${previous.token}`)
  if (!response.accessRequired) return response

  let access = readAccess(key)
  if (!access || access.token === previous?.token) {
    if (access) localStorage.removeItem(key)
    await waitForAccess(relay, key, new URL(target).origin, signal)
    access = readAccess(key)
  }
  if (!access) throw new RelayAccessError('Could not establish a relay access session.')
  signal?.throwIfAborted()
  const retry = await perform(`EchGate ${access.token}`)
  if (retry.accessRequired) throw new RelayAccessError('The relay did not accept the access session. Try again.')
  return retry
}
