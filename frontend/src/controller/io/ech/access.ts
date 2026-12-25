import { createSignal } from 'solid-js'
import type { RelayEndpoint } from '../../../model/content/url'

const REDEEM_PATH = '/_ech_gate/session'
const REDEEM_TIMEOUT = 10_000
const BACKGROUND_CHALLENGE_TIMEOUT = 20_000
const CHALLENGE_TIMEOUT = 5 * 60_000

interface Prompt {
  href: string
  interactive: () => boolean
  connecting: () => boolean
  attach: (frame: HTMLIFrameElement) => void
  cancel: () => void
}

interface Pending {
  prompt: Prompt
  result: Promise<string>
  waiting: number
}

export interface RelayAccess {
  binding: string
  token?: string
}

export class RelayAccessError extends Error { }

const pending = new Map<string, Pending>()
const [currentPrompt, setPrompt] = createSignal<Prompt>()

export const relayAccessPrompt = currentPrompt

function requestAccess(key: string, origin: string, binding: string): Pending {
  if (!window.isSecureContext) {
    throw new RelayAccessError('Relay access requires a secure page.')
  }
  const id = crypto.randomUUID()
  const challenge = new URL('/_ech_gate/client', origin)
  challenge.searchParams.set('frontend', window.location.origin)
  challenge.searchParams.set('channel', id)
  challenge.searchParams.set('binding', binding)
  const [interactive, setInteractive] = createSignal(false)
  const [connecting, setConnecting] = createSignal(false)
  let frame: HTMLIFrameElement | undefined
  let backgroundTimer: number | undefined
  let timer: number | undefined
  let resolve!: (token: string) => void
  let reject!: (reason: unknown) => void
  const result = new Promise<string>((done, fail) => { resolve = done; reject = fail })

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
    if (data.status === 'interactive' || data.status === 'connecting' || data.status === 'loading' || data.status === 'error') {
      if (!event.origin.startsWith('https://')) return
      if (data.status === 'error') {
        fail('Could not load relay access verification.')
      } else if (data.status === 'interactive') {
        window.clearTimeout(backgroundTimer)
        setConnecting(false)
        setInteractive(true)
      } else {
        if (data.status === 'loading') setInteractive(false)
        setConnecting(data.status === 'connecting')
        window.clearTimeout(backgroundTimer)
        backgroundTimer = window.setTimeout(timeout, BACKGROUND_CHALLENGE_TIMEOUT)
      }
      return
    }
    if (event.origin !== origin || typeof data.code !== 'string' || !/^[\w-]{32}$/.test(data.code)) return
    setConnecting(true)
    stopListening()
    void redeemAccess(origin, data.code)
      .then(resolve, (error) => reject(error instanceof RelayAccessError ? error
        : new RelayAccessError('Could not obtain an access token.', { cause: error })))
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
  const prompt = { href: challenge.href, interactive, connecting, attach, cancel }
  const request = { result, waiting: 0, prompt }
  pending.set(key, request)
  setPrompt(pending.values().next().value?.prompt)
  return request
}

function waitForAccess(
  relay: RelayEndpoint,
  origin: string,
  binding: string,
  signal?: AbortSignal | null,
): Promise<string> {
  signal?.throwIfAborted()
  const key = `${relay.url}:${binding}`
  const request = pending.get(key) ?? requestAccess(key, origin, binding)
  request.waiting++
  return new Promise<string>((resolve, reject) => {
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
    void request.result.then((token) => {
      if (finish()) resolve(token)
    }, (error) => {
      if (finish()) reject(error)
    })
  })
}

async function redeemAccess(origin: string, code: string): Promise<string> {
  const response = await fetch(new URL(REDEEM_PATH, origin), {
    method: 'POST',
    body: new URLSearchParams({ code }),
    redirect: 'error',
    signal: AbortSignal.timeout(REDEEM_TIMEOUT),
  })
  if (!response.ok) throw new RelayAccessError('Could not obtain an access token.')
  const { token } = await response.json() as { token?: unknown }
  if (typeof token !== 'string' || !token) {
    throw new RelayAccessError('Invalid relay access token.')
  }
  return token
}

export async function withRelayAccess<T extends { accessRequired?: boolean }>(
  relay: RelayEndpoint,
  access: RelayAccess,
  target: string,
  perform: (authorization?: string) => Promise<T>,
  signal?: AbortSignal | null,
): Promise<T> {
  signal?.throwIfAborted()
  const response = await perform(access.token && `EchGate ${access.token}`)
  if (!response.accessRequired) return response

  access.token = await waitForAccess(relay, new URL(target).origin, access.binding, signal)
  signal?.throwIfAborted()
  const retry = await perform(`EchGate ${access.token}`)
  if (retry.accessRequired) throw new RelayAccessError('The relay did not accept the verification. Try again.')
  return retry
}
