import type { Moderators, RoleOption } from '../rules/roles'
import type { Entity } from './entity'
import type { Identity } from './identity'

export interface Thread extends Entity {
  readonly moderation: Moderators
  readonly roles: RoleOption[]
  readonly number: number
  readonly board: string
  readonly topicHash: Uint8Array | null
  readonly closed: boolean
  readonly pinned: boolean
  readonly deleted: boolean
  readonly postCount: number
  readonly deletedCount: number
  readonly bump: bigint
  readonly lastPosts: number[]
  readonly admin: Identity | null
  readonly moderators: Identity[]
  readonly minPosts: number
  readonly allowArt: boolean
  readonly allowAi: boolean
  readonly allowAgi: boolean
  readonly opId: string | null
  readonly replyIds: readonly string[]
  readonly previewOrdinals: ReadonlyMap<number, number>
  readonly title: string
  readonly topic: string
  readonly locallyHidden: boolean
  readonly isPinned: boolean
  readonly opAdmin: boolean
  readonly skipped: number
}
