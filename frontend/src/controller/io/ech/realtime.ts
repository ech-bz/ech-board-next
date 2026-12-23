import { connectionInfo, type Relay } from './relay'
import type { RelayEndpoint } from '../../../model/content/url'
import { fetchWithRelayAccess, relayIsProtected, RelayAccessError, usesRelayCredentials } from './access'

export type Subscription = { kind: 'forum' | 'thread' | 'board'; id: string }

export interface RealtimeHandlers {
  onReady: (relay: Relay) => void
  onEvent: (event: string) => void
  onDrop: () => void
  onError: (error: Error) => void
  onRestored: () => void
}

const READY_TIMEOUT = 10_000

export class RealtimeClient {
  private source: EventSource | null = null
  private timer: number | null = null
  private generation = 0
  private pending: { resolve: () => void; reject: (error: Error) => void } | null = null
  private preparing: AbortController | null = null

  constructor(private handlers: RealtimeHandlers) { }

  async begin(relay: RelayEndpoint, subscription: Subscription): Promise<void> {
    this.close()
    const request = new AbortController()
    this.preparing = request
    const base = relay.endpointOf().replace(/\/$/, '')
    try {
      if (relayIsProtected(relay)) {
        const response = await fetchWithRelayAccess(relay, `${base}/api/root`, { signal: request.signal }, READY_TIMEOUT)
        if (!response.ok) throw new Error(`Relay access check failed with HTTP ${response.status}`)
      }
      request.signal.throwIfAborted()
      await this.open(relay, base, subscription)
    } catch (error) {
      if (!request.signal.aborted && !(error instanceof RelayAccessError)) this.handlers.onDrop()
      throw error
    } finally {
      if (this.preparing === request) this.preparing = null
    }
  }

  private async open(relay: RelayEndpoint, base: string, subscription: Subscription): Promise<void> {
    const source = new EventSource(`${base}/sse/${subscription.kind}/${subscription.id}`, { withCredentials: usesRelayCredentials(base) })
    this.source = source
    this.timer = window.setTimeout(() => {
      if (this.source !== source) return
      this.timer = null
      relay.report(base, false)
      if (this.pending) {
        this.pending.reject(new Error('SSE connection timeout'))
        this.pending = null
      }
      source.close()
      this.source = null
      this.generation++
    }, READY_TIMEOUT)
    const ready = new Promise<void>((resolve, reject) => { this.pending = { resolve, reject } })
    let connected = false
    source.addEventListener('append', (message) => {
      if (source === this.source && connected) this.handlers.onEvent((message as MessageEvent).data)
    })
    source.addEventListener('ready', (message) => {
      if (source !== this.source) return
      relay.report(base, true)
      if (this.timer !== null) {
        window.clearTimeout(this.timer)
        this.timer = null
      }
      try {
        this.handlers.onReady(connectionInfo(relay.url, JSON.parse((message as MessageEvent).data), relay))
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error))
        this.pending?.reject(failure)
        this.pending = null
        this.close()
        this.handlers.onError(failure)
        return
      }
      connected = true
      if (this.pending) {
        this.pending.resolve()
        this.pending = null
      } else this.handlers.onRestored()
    })
    source.onerror = () => {
      if (source !== this.source) return
      relay.report(base, false)
      if (this.timer !== null) {
        window.clearTimeout(this.timer)
        this.timer = null
      }
      const wasConnected = connected
      connected = false
      this.generation++
      const pending = this.pending
      this.pending = null
      pending?.reject(new Error('SSE connection interrupted'))
      if (wasConnected) {
        this.handlers.onDrop()
        return
      }
      source.close()
      this.source = null
    }
    return ready
  }

  get revision(): number { return this.generation }

  close(): void {
    this.preparing?.abort()
    this.preparing = null
    this.generation++
    if (this.timer !== null) {
      window.clearTimeout(this.timer)
      this.timer = null
    }
    this.source?.close()
    this.source = null
    this.pending?.reject(new Error('SSE subscription cancelled'))
    this.pending = null
  }
}
