import type { PostPart } from '../content/postPart'
import type { BanListState, HistoryState, SnapshotState, TransactionDetail, TransactionFeed } from './inspection'

export interface SecretState {
  parts: PostPart[] | null
  loading: boolean
  error: boolean
}

export interface ResourceState {
  bans: Record<string, BanListState>
  history: Record<string, HistoryState>
  snapshots: Record<string, SnapshotState>
  transactionFeeds: Record<string, TransactionFeed>
  transactionDetails: Record<string, TransactionDetail | null>
  secrets: Record<string, SecretState>
  reactions: Record<string, { preview: string; bytes: Uint8Array | null }>
}

export const resourceKey = (...parts: string[]): string => JSON.stringify(parts)
