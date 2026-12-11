import { responseError } from './errors'
import type { EntityKind, Tx } from "./protocol/entities"
import { AuthorHistoryPageSchema, HistoryPageSchema } from "./protocol/entities"
import { toHex } from '../../../model/content/hex'
import type { HistoryKind } from '../../../model/state/inspection'
import { Calls, type ForumApi } from "./forumApi"
import { BanEntriesSchema, decodeEntity, type BanValue } from "./protocol/entities"
import { parseResources } from "./relay"
import { fetchRelay } from './transport'
import type { RelayEndpoint } from '../../../model/content/url'
import { TransactionHistoryPageSchema, type Resources } from "./protocol/transactions"
const HISTORY_LIMIT = 64

export async function fetchTransactionHistory(relay: RelayEndpoint, from: string | null, signal: AbortSignal) {
  const query = from ? `?from=${encodeURIComponent(from)}` : ''
  const response = await fetchRelay(relay, `/api/history/transactions${query}`, { signal, cache: 'no-store' })
  if (!response.ok) throw await responseError(response)
  return TransactionHistoryPageSchema.parse(new Uint8Array(await response.arrayBuffer()))
}

export async function fetchHistory(
  relay: RelayEndpoint,
  kind: HistoryKind,
  id: string,
  cursor?: string | null,
): Promise<{ entries: Tx[]; next: string | null; length: bigint | null }> {
  if (kind === 'author') {
    const page = cursor ? `&from=${encodeURIComponent(cursor)}` : ''
    const response = await fetchRelay(relay, `/api/history/author/${encodeURIComponent(id)}?limit=32${page}`)
    if (!response.ok) throw await responseError(response)
    const result = AuthorHistoryPageSchema.parse(new Uint8Array(await response.arrayBuffer()))
    return { entries: result.entries, next: result.next === null ? null : toHex(result.next), length: result.length }
  }
  const page = cursor ? `&before=${cursor}` : ""
  const response = await fetchRelay(relay, `/api/debug/history/${kind}/${id}?limit=${HISTORY_LIMIT}${page}`)
  if (!response.ok) throw await responseError(response)
  const result = HistoryPageSchema.parse(new Uint8Array(await response.arrayBuffer()))
  return { entries: result.entries, next: result.next === null ? null : result.next.toString(), length: result.length }
}
export async function fetchBans(
  api: ForumApi,
  kind: "forum" | "board" | "thread",
  id: string,
): Promise<Resources<BanValue[]>> {
  const call =
    kind === "thread"
      ? Calls.thread.ban_list(id, null, 50)
      : kind === "board"
        ? Calls.board.ban_list(id, null, 50)
        : Calls.forum.ban_list(null, 50)
  const [bytes] = await api.query([call])
  return parseResources<BanValue[]>(bytes, BanEntriesSchema)
}

export interface EntitySnapshot {
  id: string
  bytes: Uint8Array
  entity: unknown
}

export async function fetchEntitySnapshot(relay: RelayEndpoint, kind: EntityKind, entityId: string): Promise<EntitySnapshot> {
  const response = await fetchRelay(relay, `/api/debug/entity/${kind}/${entityId}`)
  if (!response.ok) throw await responseError(response)
  const bytes = new Uint8Array(await response.arrayBuffer())
  return { id: entityId, bytes, entity: decodeEntity(kind, bytes) }
}
