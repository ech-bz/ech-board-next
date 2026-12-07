import type { MediaInfo } from '../entities/media'
import type { Post } from '../entities/post'
import type { ForumScope } from '../state/forum'
import { toHex } from './hex'
import { contentUrl, type ContentPath } from './url'

export function postMedia(post: Post, scope: ForumScope): MediaInfo[] {
  const path: ContentPath = [scope.boardIds[post.board], post.threadId, post.id]
  const banned = new Set(post.bannedMedia.map(toHex))
  const art = post.art ? toHex(post.art) : null
  const hashes = post.art ? [post.art, ...post.mediaHashes] : post.mediaHashes
  return hashes.map((hash) => {
    const hex = toHex(hash)
    const meta = scope.attachments[hex] ?? null
    const kind = meta?.kind.type
    return {
      thumbUrl: kind === 'image' || kind === 'video' || kind === 'audio' ? contentUrl(scope.relayUrl, path, hex, 'thumbnail') : undefined,
      fullUrl: contentUrl(scope.relayUrl, path, hex),
      meta,
      postId: post.id,
      threadId: post.threadId,
      hash: hex,
      banned: banned.has(hex),
      art: hex === art,
    }
  })
}
