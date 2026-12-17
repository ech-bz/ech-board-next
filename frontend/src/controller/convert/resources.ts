import type { ContentPath } from '../../model/content/content'
import { EntityId } from '../io/ech/protocol/entityId'
import { toHex } from '../../model/content/hex'
import { generatedImage, generatedText } from '../../model/entities/post'
import type { EntityUpdate } from '../state/entities.types'
import { boardValue, forumValue, postValue, threadValue } from './versions'

export function requiredResources(changes: EntityUpdate) {
  const contentHashes = new Map<string, ContentPath>()
  const attachmentHashes = new Map<string, ContentPath>()
  const content = (hash: Uint8Array | null, owner: ContentPath) => { if (hash) contentHashes.set(toHex(hash), owner) }
  for (const entity of changes.posts ?? []) {
    const post = postValue(entity)
    const owner: ContentPath = [EntityId.board(entity.key.board), EntityId.thread(entity.key.board, Number(post.thread)), EntityId.post(entity.key.board, Number(entity.key.number))]
    content(post.text_hash, owner)
    content(post.name_hash, owner)
    content(post.mod_note_hash, owner)
    content(generatedText(post.generation), owner)
    if (post.poll) {
      content(post.poll.title_hash, owner)
      for (const [hash] of post.poll.choices) content(hash, owner)
    }
    for (const hash of post.media_hashes) attachmentHashes.set(toHex(hash), owner)
    const image = generatedImage(post.generation)
    if (image) attachmentHashes.set(toHex(image), owner)
  }
  for (const entity of changes.threads ?? []) {
    const thread = threadValue(entity)
    content(thread.topic_hash, [EntityId.board(entity.key.board), EntityId.thread(entity.key.board, Number(entity.key.number))])
  }
  for (const entity of changes.boards ?? []) {
    const board = boardValue(entity)
    const owner: ContentPath = [EntityId.board(entity.key.slug)]
    content(board.description_hash, owner)
    for (const hash of board.reactions) attachmentHashes.set(toHex(hash), owner)
  }
  for (const entity of changes.forums ?? []) content(forumValue(entity).title_hash, ['forum'])
  return { contentHashes, attachmentHashes }
}
