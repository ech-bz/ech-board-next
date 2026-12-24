import type { RelayEndpoint } from '../../../model/content/url'
import { RequestError } from '../../../model/errors'
import { RelayAccessError, withRelayAccess, type RelayAccess } from './access'

const TRANSFER_TIMEOUT = 5_000
const RETRY_MIN_DELAY = 250
const RETRY_MAX_DELAY = 5_000

export interface RelayResponse {
  ok: boolean
  status: number
  statusText: string
  contentType: string | null
  bytes: Uint8Array
  accessRequired?: boolean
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

async function withEndpointRetry<T>(
  relay: RelayEndpoint,
  start: () => string,
  perform: (target: string) => Promise<T>,
  signal?: AbortSignal | null,
  maxAttempts = Infinity,
): Promise<T> {
  let attempt = 0
  for (;;) {
    const target = start()
    try {
      const value = await perform(target)
      relay.report(target, true)
      return value
    } catch (error) {
      if (signal?.aborted || error instanceof RelayAccessError) throw error
      relay.report(target, false)
      attempt += 1
      if (attempt >= maxAttempts) {
        const reason = error instanceof Error ? error.message : String(error)
        throw new RequestError({ code: 'Relay.Connection', params: { relay: relay.url, reason } })
      }
      await sleep(retryDelay(attempt), signal)
      if (signal?.aborted) throw error
    }
  }
}

export function retryFetch(
  relay: RelayEndpoint,
  url: () => string,
  init: RequestInit = {},
  { timeoutMs = TRANSFER_TIMEOUT, maxAttempts }: { timeoutMs?: number; maxAttempts?: number } = {},
): Promise<RelayResponse> {
  return withEndpointRetry(relay, url, async (target) => {
    const timeout = AbortSignal.timeout(timeoutMs)
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
    const response = await fetch(target, { ...init, signal })
    const bytes = new Uint8Array(await response.arrayBuffer())
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers.get('content-type'),
      bytes,
    }
  }, init.signal, maxAttempts)
}

function uploadRequest(
  url: string,
  body: XMLHttpRequestBodyInit,
  signal: AbortSignal | null | undefined,
  onProgress: ((loaded: number, total: number) => void) | undefined,
  responseTimeout: number,
  authorization?: string,
): Promise<RelayResponse> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    let timer: number | null = null
    const clear = () => {
      if (timer === null) return
      window.clearTimeout(timer)
      timer = null
    }
    const reset = (timeout = TRANSFER_TIMEOUT) => {
      clear()
      timer = window.setTimeout(() => request.abort(), timeout)
    }
    const onAbort = () => request.abort()
    const settle = () => {
      clear()
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort)
    request.open('POST', url)
    if (authorization) request.setRequestHeader('Authorization', authorization)
    request.responseType = 'arraybuffer'
    request.upload.onprogress = (event) => {
      if (onProgress && event.total > 0) onProgress(event.loaded, event.total)
      reset()
    }
    request.upload.onload = () => reset(responseTimeout)
    request.onprogress = () => reset()
    request.onreadystatechange = () => reset()
    request.onload = () => {
      settle()
      const { status, statusText } = request
      if (status === 0) {
        reject(new Error('upload failed'))
        return
      }
      const body: ArrayBuffer | null = request.response
      resolve({
        ok: status >= 200 && status < 300,
        status,
        statusText,
        contentType: request.getResponseHeader('content-type'),
        bytes: body ? new Uint8Array(body) : new Uint8Array(),
        accessRequired: status === 403 && request.getResponseHeader('x-ech-gate') === 'required',
      })
    }
    request.onerror = request.onabort = () => {
      settle()
      reject(new Error('upload failed'))
    }
    reset()
    request.send(body)
  })
}

export function uploadRelay(
  relay: RelayEndpoint,
  path: string,
  body: XMLHttpRequestBodyInit,
  signal?: AbortSignal | null,
  onProgress?: (loaded: number, total: number) => void,
  responseTimeout = TRANSFER_TIMEOUT,
  access?: RelayAccess,
): Promise<RelayResponse> {
  return withEndpointRetry(relay, () => `${relay.endpointOf()}${path}`, (target) => {
    if (!access) return uploadRequest(target, body, signal, onProgress, responseTimeout)
    return withRelayAccess(
      relay,
      access,
      target,
      (authorization) => uploadRequest(target, body, signal, onProgress, responseTimeout, authorization),
      signal,
    )
  }, signal)
}

export function fetchRelay(relay: RelayEndpoint, path: string, init?: RequestInit, timeoutMs = TRANSFER_TIMEOUT): Promise<RelayResponse> {
  return retryFetch(relay, () => `${relay.endpointOf()}${path}`, init, { timeoutMs })
}
