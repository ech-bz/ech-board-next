import { toHex } from '../../model/content/hex'
import { postValue } from '../convert/versions'
import type { ForumApi } from '../io/ech/forumApi'
import type { PostEntity } from '../io/ech/protocol/entities'

export async function readMyVotes(api: ForumApi, posts: readonly PostEntity[]): Promise<ReadonlyMap<string, readonly string[]>> {
  const keys = posts.flatMap((post) => {
    const value = postValue(post)
    return !value.deleted && value.poll?.choices.some(([, count]) => BigInt(count) !== 0n) ? [post.key] : []
  })
  if (!keys.length) return new Map()
  try {
    const votes = await api.myVotes(keys)
    return new Map(Array.from(votes, ([id, choices]) => [toHex(id), choices.map(toHex)]))
  } catch {
    return new Map()
  }
}
