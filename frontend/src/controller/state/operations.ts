import type { ForumState, PendingReaction, PostPreview, ReactionSelection } from '../../model/state/forum'
import type { Failure } from '../../model/errors'
import type { BanListState, HistoryState, SnapshotState, TransactionDetail, TransactionFeed, TransactionTab } from '../../model/state/inspection'
import type { BanScope } from '../../model/rules/permissions'
import type { SecretState } from '../../model/state/resources'
import type { VoteOperation } from '../../model/state/operations'
import type { EntityUpdate } from './entities.types'

interface OperationValues {
  'entities.reset': null
  'resources.releasePage': { keepTransactions: boolean }
  'realtime.set': ForumState['realtime']
  'realtime.enqueue': string
  'dialogs.patch': Partial<ForumState['dialogs']>
  'selection.set': ForumState['selection']
  'reaction.setBusy': { key: string; busy: boolean }
  'vote.setStatus': { key: string; status: VoteOperation | null }
  'gallery.set': ForumState['gallery']
  'audio.set': ForumState['audio']
  'audio.patch': { playing: boolean }
  'unread.set': ForumState['unread']
  'session.set': ForumState['session']
  'relay.set': { key: string; value: ForumState['relays'][string] }
  'preferences.patch': Partial<ForumState['preferences']>
  'post.hidden.set': { root: string; id: string; hidden: boolean | null }
  'draft.patch': { mode: 'reply' | 'thread'; value: Partial<Omit<ForumState['drafts']['reply'], 'revision'>> }
  'operations.patch': Partial<ForumState['operations']>
  'bans.set': { key: string; value: BanListState }
  'postBans.set': { root: string; id: string; scopes: BanScope[] }
  'history.set': { key: string; value: HistoryState }
  'snapshot.set': { key: string; value: SnapshotState }
  'transactionFeed.set': { root: string; tab: TransactionTab; value: TransactionFeed }
  'transactionDetail.set': { root: string; value: TransactionDetail | null }
  'secret.set': { key: string; value: SecretState }
  'reactionUpload.set': { key: string; value: ForumState['resources']['reactions'][string] }
  'reactionUpload.release': string[]
  'notification.add': ForumState['notifications'][number]
  'notification.remove': number
  'page.patch': Partial<ForumState['page']>
  'thread.retain': ForumState['retainedThread']
  'preview.close': readonly number[]
  'preview.release': readonly number[]
  'permissions.expire': number
  'permissions.refresh': { root: string; posts: { board: string; number: number }[]; at: number }
  'navigation.patch': Partial<ForumState['navigation']>
  'forum.error': { forumId: string; error: Failure | null }
  'entities.ingest': EntityUpdate
  'preview.set': PostPreview
  'authors.merge': { root: string; values: ForumState['scopes'][string]['authors'] }
  'reactions.confirm': { root: string; values: Iterable<readonly [string, ReactionSelection]>; txid?: string }
  'reaction.setPending': { root: string; id: string; value: PendingReaction | null }
}

export type Operation = { [K in keyof OperationValues]: { type: K; value: OperationValues[K] } }[keyof OperationValues]
export type Commit = (...operations: Operation[]) => void
