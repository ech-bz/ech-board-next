import type { EntityKind, EntityObject } from '../entities/entity'

export interface DialogState {
  threadSettings: string | null
  moderators: { kind: 'forum' | 'board' | 'thread'; threadId?: string; forumId?: string } | null
  banTarget: { postIds: string[]; threadId: string; deletePosts: boolean; txid: string | null } | null
  bans: { title: string; kind: 'forum' | 'board' | 'thread'; id: string; relayUrl?: string } | null
  boardSettings: boolean
  boardCatalog: { forumId: string; boardId: string } | null
  audioPlaylist: { forumId: string; threadId: string } | null
  createBoard: { forumId: string } | null
  forumTitle: { forumId: string } | null
  logs: { tab: EntityKind; object: EntityObject | null; relayUrl?: string } | null
  authorHistory: string | null
  transaction: { txid: string; relayUrl?: string } | null
  unbanTarget: { postId: string; threadId: string } | null
  grantTarget: { postId: string; threadId: string } | null
}

export const emptyDialogs = (): DialogState => ({ threadSettings: null, moderators: null, banTarget: null, bans: null, boardSettings: false, boardCatalog: null, audioPlaylist: null, createBoard: null, forumTitle: null, logs: null, authorHistory: null, transaction: null, unbanTarget: null, grantTarget: null })
