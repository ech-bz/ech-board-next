import type { EntityKind, EntityObject } from '../../model/entities/entity'
import { forumKey } from '../../model/selectors/forum'
import type { DialogState } from '../../model/state/dialogs'
import type { ForumState } from '../../model/state/forum'
import { type Commit } from '../commit'
import { EntityId } from '../io/ech/protocol/entityId'


export function createOverlayCommands(model: ForumState, commit: Commit) {
  return {
    openThreadSettings(threadId: string) { commit({ type: 'dialogs.patch', value: { threadSettings: threadId } }) },
    openModerators(kind: 'forum' | 'board' | 'thread', threadId?: string, forumId?: string) { commit({ type: 'dialogs.patch', value: { moderators: { kind, threadId, forumId } } }) },
    openBoardSettings() {
      const { forumId, boardId } = model.page
      if (forumId && boardId) commit({ type: 'dialogs.patch', value: { boardSettings: { forumId, boardId } } })
    },
    openBan(postIds: string[], threadId: string, deletePosts = false, txid: string | null = null) { commit({ type: 'dialogs.patch', value: { banTarget: { postIds, threadId, deletePosts, txid } } }) },
    openBanTxid(threadId: string) { commit({ type: 'dialogs.patch', value: { banTarget: { postIds: [], threadId, deletePosts: false, txid: '' } } }) },
    openBans(title: string, kind: 'forum' | 'board' | 'thread', id: string, relayUrl?: string) { commit({ type: 'dialogs.patch', value: { bans: { title, kind, id, relayUrl } } }) },
    openLogs(kind: EntityKind, object?: EntityObject, relayUrl?: string) {
      const target = object ?? (kind === 'forum' ? { kind, id: EntityId.forum() } : null)
      commit({ type: 'dialogs.patch', value: { logs: { object: target, relayUrl } } })
    },
    openAuthorHistory(esid = '') { commit({ type: 'dialogs.patch', value: { authorHistory: esid.trim().replace(/^0x/i, '').toLowerCase() } }) },
    openTransaction(txid: string, relayUrl?: string) { commit({ type: 'dialogs.patch', value: { transaction: { txid: txid.replace(/^0x/i, '').toLowerCase(), relayUrl } } }) },
    openUnban(postId: string, threadId: string) { commit({ type: 'dialogs.patch', value: { unbanTarget: { postId, threadId } } }) },
    openGrantRole(postId: string, threadId: string) { commit({ type: 'dialogs.patch', value: { grantTarget: { postId, threadId } } }) },
    closeDialog(kind: keyof DialogState) { commit({ type: 'dialogs.patch', value: { [kind]: null } }) },
    openGallery(forumId: string, postId: string, hash: string) { commit({ type: 'gallery.set', value: { forumId: forumKey(forumId), postId, hash } }) },
    closeGallery() { commit({ type: 'gallery.set', value: null }) },
    dismissNotification(id: number) { commit({ type: 'notification.remove', value: id }) }
  }
}
