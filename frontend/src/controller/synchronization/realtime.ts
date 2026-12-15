import type { ForumState } from '../../model/state/forum'
import type { Commit } from '../commit'
import { failure } from '../errors'
import type { ForumGateway } from '../forumGateway'
import { banUpdates, eventChanges } from '../ingestion/events'
import { pageReplacement } from '../ingestion/pages'
import type { PrepareEntities, Receive } from '../ingestion/receive'
import { pageSnapshot } from '../ingestion/snapshot'
import type { RealtimeEvent } from '../io/ech/protocol/events'
import { RealtimeClient, type Subscription } from '../io/ech/realtime'
import type { RelayEndpoint } from '../../model/content/url'
import type { EntityUpdate } from '../state/entities.types'

const RETRY_MIN = 100
const RETRY_MAX = 3_000

export function createRealtime(model: ForumState, commit: Commit, gateway: ForumGateway, receive: Receive, prepare: PrepareEntities, isDisposed: () => boolean, restore: () => void) {
  let events = Promise.resolve()
  let retryTimer: number | null = null
  let retryDelay = RETRY_MIN
  const tick = () => {
    retryTimer = null
    if (isDisposed()) return
    const route = model.navigation.route
    if (!route || !('forumId' in route) || model.realtime.phase === 'live') {
      retryDelay = RETRY_MIN
      return
    }
    if (model.navigation.loading || model.navigation.refreshing || model.realtime.phase === 'loading') {
      retryTimer = window.setTimeout(tick, retryDelay)
      return
    }
    restore()
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX)
    retryTimer = window.setTimeout(tick, retryDelay)
  }
  const scheduleRetry = () => {
    if (retryTimer !== null || isDisposed()) return
    retryTimer = window.setTimeout(tick, retryDelay)
  }
  const retry = () => {
    commit({ type: 'realtime.set', value: { phase: 'disconnected', events: [] } }, { type: 'navigation.patch', value: { reconnecting: true } })
    scheduleRetry()
  }
  const current = (revision: number) => !isDisposed() && revision === client.revision
  const receiveEvent = (relayUrl: string, event: RealtimeEvent) => {
    if (model.realtime.phase === 'loading') {
      commit({ type: 'realtime.enqueue', value: JSON.stringify(event) })
      return Promise.resolve()
    }
    const revision = client.revision
    const next = events.then(async () => {
      if (!current(revision) || model.realtime.phase !== 'live') return
      const changes = await eventChanges(model, gateway, relayUrl, event)
      if (current(revision) && model.realtime.phase === 'live') {
        receive(changes)
        const operations = banUpdates(model, changes.scope.forumId, event)
        if (operations.length) commit(...operations)
      }
    })
    events = next.catch((error) => {
      if (current(revision)) {
        commit({ type: 'navigation.patch', value: { error: failure(error) } })
        restore()
      }
    })
    return next
  }
  const client = new RealtimeClient({
    onReady(relay) {
      commit({ type: 'relay.set', value: { key: relay.base, value: relay } })
    },
    onEvent(event) {
      if (model.realtime.phase === 'loading') commit({ type: 'realtime.enqueue', value: event })
      else {
        const context = model.navigation.context
        if (context) {
          try { void receiveEvent(context.relayUrl, JSON.parse(event) as RealtimeEvent).catch(() => { }) }
          catch { restore() }
        }
      }
    },
    onError(error) {
      commit(
        { type: 'realtime.set', value: { phase: 'idle', events: [] } },
        { type: 'navigation.patch', value: { error: failure(error), loading: false, refreshing: false, reconnecting: false } },
      )
    },
    onDrop: retry,
    onRestored() {
      if (isDisposed()) return
      retryDelay = RETRY_MIN
      restore()
    },
  })

  return {
    client,
    receiveEvent,
    retry,
    async begin(relay: RelayEndpoint, subscription: Subscription) {
      events = Promise.resolve()
      commit({ type: 'realtime.set', value: { phase: 'loading', events: [] } })
      await client.begin(relay, subscription)
      commit({ type: 'navigation.patch', value: { reconnecting: false } })
      return client.revision
    },
    async finish(revision: number, snapshot: EntityUpdate, page: ForumState['page'], restored?: 'board' | 'thread') {
      const updates = [snapshot]
      const bans = []
      let position = 0
      while (current(revision) && model.realtime.phase === 'loading' && position < model.realtime.events.length) {
        const event = JSON.parse(model.realtime.events[position++]) as RealtimeEvent
        updates.push(await eventChanges(model, gateway, snapshot.scope.relayUrl, event, true))
        bans.push(...banUpdates(model, snapshot.scope.forumId, event))
      }
      if (!current(revision) || model.realtime.phase !== 'loading') return false
      const changes = pageSnapshot(updates, page, restored === 'board' ? snapshot.feed?.threadIds : undefined)
      const operations = prepare(changes, true)
      commit(
        ...(restored ? [] : pageReplacement(model, page)),
        ...(restored === 'thread' ? [{ type: 'page.patch' as const, value: { resyncSequence: page.resyncSequence } }] : []),
        ...operations,
        ...bans,
        { type: 'realtime.set', value: { phase: 'live', events: [] } },
        { type: 'navigation.patch', value: { loading: false, refreshing: false, reconnecting: false, error: null } },
      )
      return true
    },
    close() {
      events = Promise.resolve()
      client.close()
      commit({ type: 'realtime.set', value: { phase: 'idle', events: [] } })
    },
  }
}

export type Realtime = ReturnType<typeof createRealtime>
