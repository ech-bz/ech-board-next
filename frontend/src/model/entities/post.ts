import type { PostPart } from '../content/postPart'
import type { BanScope } from '../rules/permissions'
import type { PostRole } from '../rules/roles'
import type { Counter, Entity } from './entity'
import type { Identity } from './identity'
import type { MediaInfo } from './media'
import type { PostReference } from './postReference'
import type { ReactionInfo } from './reaction'
import type { VoteStatus } from '../state/operations'

export interface Poll {
  readonly titleHash: Uint8Array
  readonly multiple: boolean
  readonly minPosts: number
  readonly choices: readonly Counter[]
}

export interface PostGeneration {
  readonly kind: 'Art' | 'Ai' | 'Agi'
  readonly hash: Uint8Array
}

export function generatedImage(generation: PostGeneration | null): Uint8Array | null {
  return generation?.kind === 'Art' ? generation.hash : null
}

export function generatedText(generation: PostGeneration | null): Uint8Array | null {
  return generation && generation.kind !== 'Art' ? generation.hash : null
}

export function postHasAttachments(post: Post): boolean {
  return post.mediaHashes.length > 0 || post.generation?.kind === 'Art' || post.poll !== null
}

export interface Post extends Entity {
  readonly number: number
  readonly board: string
  readonly threadNumber: number
  readonly author: string | null
  readonly createdAt: number
  readonly textHash: Uint8Array | null
  readonly mediaHashes: Uint8Array[]
  readonly generation: PostGeneration | null
  readonly nameHash: Uint8Array | null
  readonly country: number | null
  readonly postcount: bigint | null
  readonly threadcount: bigint | null
  readonly deleted: boolean
  readonly bannedMedia: Uint8Array[]
  readonly edited: boolean
  readonly poll: Poll | null
  readonly pollTitle: string | null
  readonly pollChoices: readonly { hash: string; text: string | null; count: bigint; share: number }[]
  readonly pollTotalVotes: bigint
  readonly myVote: readonly string[]
  readonly voteStatus: VoteStatus | undefined
  readonly reactionCounts: Counter[]
  readonly moderatorNoteHash: Uint8Array | null
  readonly txid: Uint8Array
  readonly bannedScopes: BanScope[]
  readonly threadId: string
  readonly relNum: number | null
  readonly op: boolean
  readonly name: string | null
  readonly tripText: string | null
  readonly tripSecured: boolean
  readonly flagUrl: string | null
  readonly hasText: boolean
  readonly parts: PostPart[]
  readonly plain: string
  readonly aiText: string | null
  readonly aiParts: PostPart[]
  readonly lineCount: number
  readonly refs: readonly PostReference[]
  readonly refsRevision: number
  readonly media: readonly MediaInfo[]
  readonly reactions: readonly ReactionInfo[]
  readonly reactionGlyph: string | null
  readonly myReaction: string | null
  readonly myReactionBase: string | null
  readonly reactionPending: boolean
  readonly repliedMine: boolean
  readonly mine: boolean
  readonly role: PostRole
  readonly canEdit: boolean
  readonly canDelete: boolean
  readonly canRestore: boolean
  readonly canBanMedia: boolean
  readonly canUnbanMedia: boolean
  readonly deadline: number | null
  readonly hidden: boolean
  readonly hideRuleName: string | null
  readonly locallyHidden: boolean
  readonly locallyVisible: boolean
}
