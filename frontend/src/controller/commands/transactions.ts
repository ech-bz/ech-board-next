import { createEffect, createMemo, on, onCleanup } from 'solid-js'
import { toHex } from '../../model/content/hex'
import type { ForumState } from '../../model/state/forum'
import type { TransactionDetail, TransactionFeed } from '../../model/state/inspection'
import type { Commit } from '../commit'
import { formatDebugValue } from '../convert/debug'
import { failure } from '../errors'
import type { ForumGateway } from '../forumGateway'
import { fetchTransactionHistory } from '../io/ech/admin'

const EMPTY_FEED: TransactionFeed = { entries: [], next: null, loading: null, paused: false, error: null, olderError: null }

export function createTransactionCommands(model: ForumState, commit: Commit, gateway: ForumGateway) {
  const activeRoot = createMemo(() => {
    const root = model.navigation.context?.forumId
    if (model.navigation.route?.page !== 'transactions') return null
    return root && model.page.mode === 'transactions' && model.page.forumId === root ? root : null
  })
  const paused = createMemo(() => model.resources.transactionFeeds[activeRoot() ?? '']?.paused ?? false)
  let historyRequest: AbortController | null = null
  let detailRequest: AbortController | null = null

  const loadHistory = async (older: boolean) => {
    const root = activeRoot()
    const relayUrl = model.navigation.context?.relayUrl
    if (!root || !relayUrl || historyRequest) return
    const feed = model.resources.transactionFeeds[root] ?? EMPTY_FEED
    if (older ? !feed.next : feed.paused) return
    const write = (value: TransactionFeed) => commit({ type: 'transactionFeed.set', value: { root, value } })
    const request = new AbortController()
    historyRequest = request
    write({ ...feed, loading: older ? 'older' : 'latest' })
    try {
      const api = await gateway.connect(relayUrl)
      const page = await fetchTransactionHistory(api.relay.endpoint, older ? feed.next : null, request.signal)
      if (request.signal.aborted || activeRoot() !== root) return
      const entries = page.entries.map((entry) => ({
        txid: toHex(entry.txid).slice(2),
        time: entry.time === null ? null : Number(entry.time),
        function: entry.function,
      }))
      write({
        entries: older ? [...feed.entries, ...entries] : entries,
        next: page.next ? toHex(page.next).slice(2) : null,
        loading: null,
        paused: feed.paused || (older && entries.length > 0),
        error: null,
        olderError: older ? null : feed.olderError,
      })
    } catch (error) {
      if (!request.signal.aborted && activeRoot() === root) {
        write({ ...feed, loading: null, ...(older ? { olderError: failure(error) } : { error: failure(error) }) })
      }
    } finally {
      if (historyRequest === request) historyRequest = null
    }
  }

  createEffect(on(activeRoot, (root) => {
    if (!root) return
    onCleanup(() => {
      historyRequest?.abort()
      historyRequest = null
    })
    void loadHistory(false)
  }))

  createEffect(on([activeRoot, paused], ([root, stopped]) => {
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
      const tx = (await api.transactions([txid], request.signal)).get(txid)
      if (current()) {
        write(tx ? { txid, status: 'ready', data: formatDebugValue(tx) } : { txid, status: 'missing' })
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
