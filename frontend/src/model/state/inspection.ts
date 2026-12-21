import type { Failure } from '../errors'
import type { Ban } from '../entities/ban'
import type { HistoryEvent } from '../entities/event'
import type { EntityKind } from '../entities/entity'

export type HistoryKind = EntityKind | 'author'

export interface BanListState {
  items: Ban[]
  loading: boolean
  error: Failure | null
}

export interface HistoryState {
  items: HistoryEvent[]
  next: string | null
  loading: boolean
  loadingMore: boolean
  error: Failure | null
}

export interface SnapshotState {
  data: { id: string; hex: string; entity: unknown } | null
  loading: boolean
  error: Failure | null
}

export interface TransactionSummary {
  txid: string
  time: number | null
  function: string
}

export interface PostSummary {
  txid: string
  postId: string
}

export type TransactionTab = 'all' | 'posts'

export function transactionFeedKey(root: string, tab: TransactionTab): string {
  return tab === 'all' ? root : `${root}/posts`
}

export interface TransactionFeed {
  entries: (TransactionSummary | PostSummary)[]
  next: string | null
  loading: 'latest' | 'older' | null
  paused: boolean
  error: Failure | null
  olderError: Failure | null
}

export type TransactionDetail =
  | { txid: string; status: 'loading' | 'missing' }
  | { txid: string; status: 'ready'; data: unknown }
  | { txid: string; status: 'error'; error: Failure }

export function transactionId(value: string): string | null {
  const txid = value.trim().replace(/^0x/i, '').toLowerCase()
  return /^[0-9a-f]{64}$/.test(txid) ? txid : null
}
