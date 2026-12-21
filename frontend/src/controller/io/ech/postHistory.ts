import { toHex } from '../../../model/content/hex'
import type { PostSummary } from '../../../model/state/inspection'
import { fetchTransactionHistory } from './admin'
import type { ForumApi } from './forumApi'
import { PostKeySchema, postCreationFunctions } from './protocol/entities'
import { EntityId } from './protocol/entityId'

const PAGE_SIZE = 20

export function createPostHistory() {
  const postIds = new Map<string, string | null>()

  return async (api: ForumApi, from: string | null, signal: AbortSignal): Promise<{ entries: PostSummary[]; next: string | null }> => {
    const page = await fetchTransactionHistory(api.relay.endpoint, from, signal)
    const posts = page.entries.filter((entry) => postCreationFunctions.has(entry.function))
    const txids = posts.slice(0, PAGE_SIZE).map((entry) => toHex(entry.txid))
    const missing = txids.filter((txid) => !postIds.has(txid))
    const transactions = await api.transactions(missing, signal)
    signal.throwIfAborted()
    for (const [txid, { result }] of transactions) {
      try {
        const post = PostKeySchema.parse(result)
        const number = Number(post.number)
        postIds.set(txid, Number.isSafeInteger(number) ? EntityId.post(post.board, number) : null)
      } catch {
        postIds.set(txid, null)
      }
    }
    const next = posts[PAGE_SIZE]?.txid ?? page.next
    return {
      entries: txids.flatMap((txid) => {
        const postId = postIds.get(txid)
        return postId ? [{ txid, postId }] : []
      }),
      next: next && toHex(next),
    }
  }
}
