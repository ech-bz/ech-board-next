import type { MediaInfo } from '../entities/media'
import { generatedImage, type Post } from '../entities/post'
import type { ForumScope } from '../state/forum'
import { toHex } from './hex'
import { contentUrl, type ContentPath } from './content'
import type { RelayEndpoint } from './url'

export function postMedia(post: Post, scope: ForumScope, relay: RelayEndpoint): MediaInfo[] {
  const path: ContentPath = [scope.boardIds[post.board], post.threadId, post.id]
  const banned = new Set(post.bannedMedia.map(toHex))
  const image = generatedImage(post.generation)
  const art = image ? toHex(image) : null
  const hashes = image ? [image, ...post.mediaHashes] : post.mediaHashes
  return hashes.map((hash) => {
    const hex = toHex(hash)
    const meta = scope.attachments[hex] ?? null
    const kind = meta?.kind.type
    return {
      thumbUrl: kind === 'image' || kind === 'video' || kind === 'audio' ? contentUrl(relay, path, hex, 'thumbnail') : undefined,
      fullUrl: contentUrl(relay, path, hex),
      relay,
      path,
      meta,
      postId: post.id,
      threadId: post.threadId,
      hash: hex,
      banned: banned.has(hex),
      art: hex === art,
    }
  })
}
