import { blake2b } from '@noble/hashes/blake2'
import type { PostGeneration } from '../../model/entities/post'
import type { BoardEntity, ForumEntity, PostEntity, ThreadEntity, UserEntity } from '../io/ech/protocol/entities'

const EMPTY_TITLE_HASH = blake2b(new Uint8Array(), { dkLen: 32 })

export function postValue(entity: PostEntity) {
  switch (entity.value.$kind) {
    case 'V1': return { ...entity.value.V1, generation: null, poll: legacyPoll(entity.value.V1) }
    case 'V2': {
      const { art, ...value } = entity.value.V2
      return { ...value, generation: legacyGeneration(art, null), poll: legacyPoll(value) }
    }
    case 'V3': {
      const { art, ai, ...value } = entity.value.V3
      return { ...value, generation: legacyGeneration(art, ai), poll: legacyPoll(value) }
    }
    case 'V4': {
      const { art, ai, ...value } = entity.value.V4
      return { ...value, generation: legacyGeneration(art, ai) }
    }
    case 'V5': {
      const { generation, ...value } = entity.value.V5
      const result: PostGeneration | null = generation && {
        kind: generation.$kind,
        hash: generation.$kind === 'Art' ? generation.Art : generation.$kind === 'Ai' ? generation.Ai : generation.Agi,
      }
      return { ...value, generation: result }
    }
    default: throw new Error('Unsupported post version')
  }
}

function legacyGeneration(art: Uint8Array | null, ai: Uint8Array | null): PostGeneration | null {
  if (art) return { kind: 'Art', hash: art }
  return ai ? { kind: 'Ai', hash: ai } : null
}

function legacyPoll<T>(value: { multi_vote: boolean; votes: T[] }) {
  return value.votes.length ? { title_hash: EMPTY_TITLE_HASH, multiple: value.multi_vote, min_posts: 0, choices: value.votes } : null
}

export function threadValue(entity: ThreadEntity) {
  switch (entity.value.$kind) {
    case 'V1': return { ...entity.value.V1, min_posts: 0n, allow_art: true, allow_ai: true, allow_agi: true }
    case 'V2': return { ...entity.value.V2, allow_art: true, allow_ai: true, allow_agi: true }
    case 'V3': return { ...entity.value.V3, allow_ai: true, allow_agi: true }
    case 'V4': return { ...entity.value.V4, allow_agi: entity.value.V4.allow_ai }
    case 'V5': return entity.value.V5
    default: throw new Error('Unsupported thread version')
  }
}

export function boardValue(entity: BoardEntity) {
  switch (entity.value.$kind) {
    case 'V1': return entity.value.V1
    default: throw new Error('Unsupported board version')
  }
}

export function forumValue(entity: ForumEntity) {
  switch (entity.value.$kind) {
    case 'V1': return entity.value.V1
    default: throw new Error(`Unsupported forum version: ${entity.value.$kind}`)
  }
}

export function userValue(entity: UserEntity) {
  switch (entity.value.$kind) {
    case 'V1': return { last_post: entity.value.V1.last_post, last_reaction: entity.value.V1.last_reaction, board_counters: new Map() }
    case 'V2': return entity.value.V2
    default: throw new Error('Unsupported user version')
  }
}

