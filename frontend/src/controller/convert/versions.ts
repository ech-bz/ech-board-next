import type { BoardEntity, ForumEntity, PostEntity, ThreadEntity, UserEntity } from '../io/ech/protocol/entities'

export function postValue(entity: PostEntity) {
  switch (entity.value.$kind) {
    case 'V1': return { ...entity.value.V1, art: null, ai: null }
    case 'V2': return { ...entity.value.V2, ai: null }
    case 'V3': return entity.value.V3
    default: throw new Error('Unsupported post version')
  }
}

export function threadValue(entity: ThreadEntity) {
  switch (entity.value.$kind) {
    case 'V1': return { ...entity.value.V1, min_posts: 0n, allow_art: true, allow_ai: true }
    case 'V2': return { ...entity.value.V2, allow_art: true, allow_ai: true }
    case 'V3': return { ...entity.value.V3, allow_ai: true }
    case 'V4': return entity.value.V4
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

