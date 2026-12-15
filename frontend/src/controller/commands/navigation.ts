import { currentBoard, currentScope, forumKey } from '../../model/selectors/forum'
import { toHex } from '../../model/content/hex'
import { findForum } from '../../model/selectors/navigation'
import type { ForumState } from '../../model/state/forum'
import type { ForumInfo, Route } from '../../model/state/navigation'
import type { Commit } from '../commit'
import { failure } from '../errors'
import type { ForumGateway } from '../forumGateway'
import { boardChanges, forumChanges, pageReplacement, threadChanges } from '../ingestion/pages'
import type { Receive } from '../ingestion/receive'
import { saveCollapsedForums, saveSidebarCollapsed } from '../io/browser/preferences'
import { saveForums, SUGGESTED_RELAY_URL } from '../io/browser/relays'
import { EntityId } from '../io/ech/protocol/entityId'
import type { Realtime } from '../synchronization/realtime'

export function createNavigation(model: ForumState, commit: Commit, gateway: ForumGateway, receive: Receive, ready: Promise<void>, realtime: Realtime, isDisposed: () => boolean, notify: (error: unknown) => void) {
  let generation = 0
  let routeKey: string | null = null
  let restoredBoard = false
  const navigate = async (route: Route, { background = false, restoreHistory = false } = {}): Promise<Route | null> => {
    await ready
    if (isDisposed()) return null
    if ('forumId' in route) commit({ type: 'navigation.patch', value: { lastContentRoute: route } })
    const target = 'forumId' in route
      ? findForum(model, route.forumId)
      : (model.navigation.context ? findForum(model, model.navigation.context.forumId) : null) ?? (model.navigation.defaultForumId ? findForum(model, model.navigation.defaultForumId) : null) ?? model.navigation.forums[0] ?? null
    if ('forumId' in route && !target) {
      generation++
      routeKey = null
      restoredBoard = false
      realtime.close()
      commit({ type: 'navigation.patch', value: { route, context: null, loading: false, refreshing: false, reconnecting: false, error: 'Forum relay is unavailable' } })
      return null
    }
    const context = target ? { forumId: forumKey(target.forumId), relayUrl: target.relayUrl } : null
    if (route.page === 'boards' || route.page === 'settings') {
      generation++
      routeKey = null
      restoredBoard = false
      realtime.close()
      const page: ForumState['page'] = { revision: model.page.revision + 1, forumId: context?.forumId ?? null, boardId: null, threadId: null, mode: null, loadingMore: false, resyncSequence: model.page.resyncSequence }
      commit(...pageReplacement(model, page), { type: 'navigation.patch', value: { route, context, error: null, loading: false, refreshing: false, reconnecting: false } })
      return null
    }
    if (!context) { commit({ type: 'navigation.patch', value: { loading: false, error: 'Forum relay is unavailable' } }); return null }
    const key = route.page === 'transactions' ? `${context.forumId}/transactions`
      : route.page === 'thread' ? `${context.forumId}/${route.slug}/${route.threadNum}`
      : `${context.forumId}/${route.slug}/${route.page}`
    if (routeKey === key && !model.navigation.error) { commit({ type: 'navigation.patch', value: { route } }); return null }
    routeKey = key
    const request = ++generation
    realtime.close()
    const saved = restoreHistory && route.page === 'board' ? model.scopes[context.forumId]?.boardViews[route.slug] : undefined
    const threadId = route.page === 'thread' ? EntityId.thread(route.slug, route.threadNum) : null
    const retained = model.retainedThread
    const resumeThread = threadId !== null && retained?.forumId === context.forumId && retained.threadId === threadId
    restoredBoard = !!saved
    const boardId = (saved || resumeThread) && 'slug' in route ? EntityId.board(route.slug) : null
    const page: ForumState['page'] = { revision: model.page.revision + 1, forumId: context.forumId, boardId, threadId: resumeThread ? threadId : null, mode: resumeThread ? 'thread' : boardId ? 'board' : null, loadingMore: false, resyncSequence: model.page.resyncSequence + Number(background || resumeThread) }
    const refresh = !!saved || resumeThread || (background && model.page.forumId === context.forumId)
    commit(
      { type: 'navigation.patch', value: { route, context, error: null, loading: !refresh, refreshing: refresh } },
      ...(threadId !== null && !resumeThread && retained ? [{ type: 'thread.retain' as const, value: null }] : []),
      ...(resumeThread ? pageReplacement(model, { ...page, resyncSequence: model.page.resyncSequence }) : []),
      ...(saved && boardId ? [
        ...pageReplacement(model, page),
        { type: 'entities.ingest' as const, value: { scope: context, feed: { boardId, threadIds: [...saved.threadIds], next: saved.next } } },
      ] : []),
    )
    try {
      const subscription = route.page === 'thread'
        ? { kind: 'thread' as const, id: EntityId.thread(route.slug, route.threadNum) }
        : route.page === 'transactions'
          ? { kind: 'forum' as const, id: EntityId.forum() }
          : { kind: 'board' as const, id: EntityId.board(route.slug) }
      const connected = await gateway.connect(context.relayUrl)
      if (isDisposed() || request !== generation) return null
      const revision = await realtime.begin(connected.relay.endpoint, subscription)
      if (isDisposed() || request !== generation) return null
      if (route.page === 'thread') {
        const data = await gateway.readThread(context.relayUrl, route.slug, route.threadNum)
        if (isDisposed() || request !== generation) return null
        await realtime.finish(revision, threadChanges(data), { ...page, boardId: EntityId.board(route.slug), threadId: data.threadId, mode: 'thread' }, resumeThread ? 'thread' : undefined)
      } else if (route.page === 'transactions') {
        const data = await gateway.readForum(context.relayUrl)
        if (isDisposed() || request !== generation) return null
        await realtime.finish(revision, forumChanges(data), { ...page, mode: 'transactions' })
      } else {
        const data = saved
          ? await gateway.readBoardPreviews(context.relayUrl, route.slug, saved.threadIds, saved.next)
          : await gateway.readBoard(context.relayUrl, route.slug)
        if (isDisposed() || request !== generation) return null
        await realtime.finish(revision, boardChanges(data), { ...page, boardId: data.boardId, mode: 'board' }, saved ? 'board' : undefined)
      }
    } catch (error) {
      if (request === generation && !isDisposed()) {
        routeKey = null
        if (model.realtime.phase !== 'disconnected') realtime.close()
        commit({ type: 'navigation.patch', value: { error: saved || resumeThread ? null : failure(error), loading: false, refreshing: false } })
        if (saved || resumeThread) realtime.retry()
      }
    }
    return null
  }
  const loadForum = async (forum: ForumInfo): Promise<void> => {
    try {
      const data = await gateway.readForum(forum.relayUrl)
      if (isDisposed()) return
      receive(forumChanges(data), { type: 'forum.error', value: { forumId: forum.forumId, error: null } })
    } catch (error) {
      if (isDisposed()) return
      commit({ type: 'forum.error', value: { forumId: forum.forumId, error: failure(error) } })
    }
  }
  return {
    navigate,
    async loadForums() {
      await ready
      await Promise.all(model.navigation.forums.map((forum) => loadForum(forum)))
    },
    async suggestRelay() {
      await ready
      if (isDisposed()) return
      if (model.navigation.forums.some((forum) => forum.relayUrl === SUGGESTED_RELAY_URL)) return
      try {
        const source = model.navigation.forums.find((forum) => forum.forumId === model.navigation.defaultForumId) ?? model.navigation.forums[0] ?? null
        if (!source) return
        const user = await gateway.readUser(source.relayUrl)
        if (!user || user.postCount < 1) return
        const api = await gateway.connect(SUGGESTED_RELAY_URL)
        if (isDisposed()) return
        const forumId = forumKey(toHex(api.root))
        if (model.navigation.forums.some((forum) => forum.forumId === forumId)) return
        const forums = [...model.navigation.forums, { forumId, relayUrl: SUGGESTED_RELAY_URL }]
        commit({ type: 'navigation.patch', value: { forums } })
        saveForums(forums)
        await loadForum({ forumId, relayUrl: SUGGESTED_RELAY_URL })
      } catch { }
    },
    async retryForum(forumId: string) {
      const forum = model.navigation.forums.find((item) => item.forumId === forumId)
      if (forum) await loadForum(forum)
    },
    async addRelay(value: string) {
      try {
        const trimmed = value.trim().replace(/\/+$/, '')
        if (!trimmed) return
        const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
        const api = await gateway.connect(url)
        const forumId = forumKey(toHex(api.root))
        const known = model.navigation.forums.some((forum) => forum.forumId === forumId)
        const forums = known ? model.navigation.forums : [...model.navigation.forums, { forumId, relayUrl: url }]
        commit({ type: 'navigation.patch', value: { forums } })
        saveForums(forums)
        await ready
        await loadForum({ forumId, relayUrl: url })
      } catch (error) {
        notify(error)
      }
    },
    toggleSidebar() {
      const collapsed = !model.navigation.collapsed
      commit({ type: 'navigation.patch', value: { collapsed } })
      saveSidebarCollapsed(collapsed)
    },
    toggleForum(forumId: string) {
      const key = forumKey(forumId)
      const collapsedForums = model.navigation.collapsedForums.includes(key)
        ? model.navigation.collapsedForums.filter((id) => id !== key)
        : [...model.navigation.collapsedForums, key]
      commit({ type: 'navigation.patch', value: { collapsedForums } })
      saveCollapsedForums(collapsedForums)
    },
    async removeRelay(forumId: string) {
      const key = forumKey(forumId)
      if (key === model.navigation.defaultForumId) return
      if (!model.navigation.forums.some((forum) => forum.forumId === key)) return
      const route = model.navigation.route
      if (route && 'forumId' in route && forumKey(route.forumId) === key) await navigate({ page: 'boards' })
      const forums = model.navigation.forums.filter((forum) => forum.forumId !== key)
      const collapsedForums = model.navigation.collapsedForums.filter((id) => id !== key)
      const fallback = forums.find((forum) => forum.forumId === model.navigation.defaultForumId) ?? forums[0] ?? null
      const current = model.navigation.context?.forumId === key
      const context = current ? (fallback ? { forumId: fallback.forumId, relayUrl: fallback.relayUrl } : null) : undefined
      commit({ type: 'navigation.patch', value: { forums, collapsedForums, ...(context === undefined ? {} : { context }) } })
      saveForums(forums)
      saveCollapsedForums(collapsedForums)
    },
    async loadMoreThreads() {
      const scope = currentScope(model), board = currentBoard(model)
      const feed = scope && board ? scope.boardPages[board.id] : null
      if (!scope || !board || feed?.next == null || model.page.loadingMore || model.navigation.refreshing || model.navigation.loading) return
      const request = generation
      commit({ type: 'page.patch', value: { loadingMore: true } })
      try {
        const data = await gateway.readBoard(scope.relayUrl, board.slug, feed.next)
        if (!isDisposed() && request === generation && model.scopes[scope.root] === scope) receive(boardChanges(data, true))
      } catch (error) {
        if (request === generation && !isDisposed()) notify(error)
      } finally { if (request === generation && !isDisposed()) commit({ type: 'page.patch', value: { loadingMore: false } }) }
    },
    cancelNavigation() { generation++; realtime.close() },
    refreshPage(reconnecting = false) {
      const route = model.navigation.route
      if (!route) return
      routeKey = null
      return navigate(route, { background: true, restoreHistory: reconnecting && restoredBoard })
    },
  }
}
