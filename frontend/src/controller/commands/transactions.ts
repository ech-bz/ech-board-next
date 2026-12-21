import { createEffect, createMemo, on, onCleanup } from 'solid-js'
import { toHex } from '../../model/content/hex'
import type { ForumState } from '../../model/state/forum'
import { transactionFeedKey, type TransactionDetail, type TransactionFeed, type TransactionTab } from '../../model/state/inspection'
import type { Commit } from '../commit'
import { formatDebugValue } from '../convert/debug'
import { failure } from '../errors'
import type { ForumGateway } from '../forumGateway'
import { postCardChanges } from '../ingestion/pages'
import type { Receive } from '../ingestion/receive'
import { fetchTransactionHistory } from '../io/ech/admin'
import { createPostHistory } from '../io/ech/postHistory'
import { describeTransactionResult } from '../io/ech/protocol/debug'

const EMPTY_FEED: TransactionFeed = { entries: [], next: null, loading: null, paused: false, error: null, olderError: null }

export function createTransactionCommands(model: ForumState, commit: Commit, gateway: ForumGateway, receive: Receive) {
  const transactionTab = (): TransactionTab => {
    const route = model.navigation.route
    return route?.page === 'transactions' ? route.tab : 'all'
  }
  const activeRoot = createMemo(() => {
    const root = model.navigation.context?.forumId
    if (model.navigation.route?.page !== 'transactions') return null
    return root && model.page.mode === 'transactions' && model.page.forumId === root ? root : null
  })
  const paused = createMemo(() => model.resources.transactionFeeds[transactionFeedKey(activeRoot() ?? '', transactionTab())]?.paused ?? false)
  let historyRequest: AbortController | null = null
  let detailRequest: AbortController | null = null
  let postHistoryRoot: string | null = null
  let postHistory = createPostHistory()

  const loadHistory = async (older: boolean) => {
    const root = activeRoot()
    const relayUrl = model.navigation.context?.relayUrl
    if (!root || !relayUrl || historyRequest) return
    const tab = transactionTab()
    const key = transactionFeedKey(root, tab)
    const revision = model.page.revision
    const feed = model.resources.transactionFeeds[key] ?? EMPTY_FEED
    const missingPosts = (entries: TransactionFeed['entries']) => {
      const entities = model.scopes[root]?.entities
      return entries.flatMap((entry) => {
        if (!('postId' in entry)) return []
        const post = entities?.posts[entry.postId]
        return post && entities?.threads[post.threadId] ? [] : [entry.postId]
      })
    }
    const restoreCards = !older && feed.paused
    if (older ? !feed.next : restoreCards && !missingPosts(feed.entries).length) return
    const operation = (value: TransactionFeed) => ({ type: 'transactionFeed.set' as const, value: { root, tab, value } })
    const request = new AbortController()
    const current = () => !request.signal.aborted && activeRoot() === root && transactionTab() === tab && model.page.revision === revision
    historyRequest = request
    commit(operation({ ...feed, loading: older ? 'older' : 'latest' }))
    try {
      const api = await gateway.connect(relayUrl)
      if (!current()) return
      const cursor = older ? feed.next : null
      let entries: TransactionFeed['entries'] = feed.entries
      let next = feed.next
      if (!restoreCards) {
        if (tab === 'posts') {
          if (postHistoryRoot !== root) {
            postHistoryRoot = root
            postHistory = createPostHistory()
          }
          const page = await postHistory(api, cursor, request.signal)
          entries = page.entries
          next = page.next
        } else {
          const page = await fetchTransactionHistory(api.relay.endpoint, cursor, request.signal)
          entries = page.entries.map((entry) => ({
            txid: toHex(entry.txid),
            time: entry.time === null ? null : Number(entry.time),
            function: entry.function,
          }))
          next = page.next && toHex(page.next)
        }
      }
      if (!current()) return
      const ids = missingPosts(entries)
      const cards = ids.length ? await gateway.readPostCards(api, ids, request.signal) : null
      if (!current()) return
      const loaded = operation({
        entries: older ? [...feed.entries, ...entries] : entries,
        next,
        loading: null,
        paused: feed.paused || (older && (tab === 'posts' || entries.length > 0)),
        error: null,
        olderError: older ? null : feed.olderError,
      })
      if (cards) receive(postCardChanges(cards), loaded)
      else commit(loaded)
    } catch (error) {
      if (current()) {
        commit(operation({ ...feed, loading: null, ...(older ? { olderError: failure(error) } : { error: failure(error) }) }))
      }
    } finally {
      if (historyRequest === request) historyRequest = null
    }
  }

  createEffect(on([activeRoot, transactionTab, () => model.page.revision], ([root, tab]) => {
    if (!root) return
    onCleanup(() => {
      if (historyRequest) {
        historyRequest.abort()
        historyRequest = null
        const feed = model.resources.transactionFeeds[transactionFeedKey(root, tab)]
        if (feed?.loading) commit({ type: 'transactionFeed.set', value: { root, tab, value: { ...feed, loading: null } } })
      }
    })
    void loadHistory(false)
  }))

  createEffect(on([activeRoot, transactionTab, paused], ([root, , stopped]) => {
    if (!root || stopped) return
    const timer = window.setInterval(() => { void loadHistory(false) }, 5_000)
    onCleanup(() => window.clearInterval(timer))
  }))

  const selectedTxid = () => model.navigation.route?.page === 'transactions' ? model.navigation.route.txid : undefined
  const loadTransaction = async () => {
    const root = activeRoot()
    const txid = selectedTxid()
    const relayUrl = model.navigation.context?.relayUrl
    if (!root || !relayUrl || detailRequest) return
    const write = (value: TransactionDetail | null) => commit({ type: 'transactionDetail.set', value: { root, value } })
    if (!txid) { write(null); return }
    const request = new AbortController()
    detailRequest = request
    const current = () => !request.signal.aborted && activeRoot() === root && selectedTxid() === txid
    write({ txid, status: 'loading' })
    try {
      const api = await gateway.connect(relayUrl)
      if (!current()) return
      const record = (await api.transactions([txid], request.signal)).get(txid)
      if (current()) {
        const data = record && formatDebugValue({
          ...record.tx,
          result: describeTransactionResult(record),
        })
        write(record ? { txid, status: 'ready', data } : { txid, status: 'missing' })
      }
    } catch (error) {
      if (current()) write({ txid, status: 'error', error: failure(error) })
    } finally {
      if (detailRequest === request) detailRequest = null
    }
  }

  createEffect(on([activeRoot, selectedTxid], () => {
    onCleanup(() => {
      detailRequest?.abort()
      detailRequest = null
    })
    void loadTransaction()
  }))

  return {
    refreshTransactions: () => loadHistory(false),
    loadMoreTransactions: () => loadHistory(true),
    loadTransaction,
  }
}
