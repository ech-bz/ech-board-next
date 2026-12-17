import { withDerived } from '../../model/derive'
import type { Post } from '../../model/entities/post'
import { postEquality, postFields } from '../../model/selectors/post'
import type { ForumState } from '../../model/state/forum'
import type { PostEntity, Tx } from '../io/ech/protocol/entities'
import { txContext, txSender } from './genesis'
import { convertIdentity } from './identity'
import { postValue } from './versions'

export function convertPost(entity: PostEntity, model: ForumState, root: string, id: string, tx: Tx): Post {
  const value = postValue(entity)
  const context = txContext(tx)
  return withDerived({
    id,
    sequence: entity.history.length,
    number: Number(entity.key.number),
    board: entity.key.board,
    threadNumber: Number(value.thread),
    author: txSender(tx),
    createdAt: context.time,
    textHash: value.text_hash?.slice() ?? null,
    mediaHashes: value.media_hashes.map((hash) => hash.slice()),
    generation: value.generation && { kind: value.generation.kind, hash: value.generation.hash.slice() },
    nameHash: value.name_hash?.slice() ?? null,
    country: context.country,
    postcount: value.postcount === null ? null : BigInt(value.postcount),
    threadcount: value.threadcount === null ? null : BigInt(value.threadcount),
    deleted: value.deleted,
    bannedMedia: value.banned_media.map((hash) => hash.slice()),
    edited: value.edited,
    tripText: context.trip?.value ?? null,
    tripSecured: context.trip?.secured ?? false,
    poll: value.poll ? {
      titleHash: value.poll.title_hash.slice(),
      multiple: value.poll.multiple,
      minPosts: Number(value.poll.min_posts),
      choices: value.poll.choices.map(([hash, count]) => ({ hash: hash.slice(), count: BigInt(count) })),
    } : null,
    reactionCounts: value.reactions.map(([hash, count]) => ({ hash: hash.slice(), count: BigInt(count) })),
    moderatorNoteHash: value.mod_note_hash?.slice() ?? null,
    txid: entity.genesis.slice(),
  }, postFields(model, root, id), postEquality)
}
