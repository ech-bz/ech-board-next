import { blake2b } from '@noble/hashes/blake2'
import { toHex } from '../../model/content/hex'
import { validBoardSlug } from '../../model/rules/board'
import { roleForForumSettings } from '../../model/rules/permissions'
import { roleTweak } from '../../model/rules/roles'
import { forumKey } from '../../model/selectors/forum'
import type { ForumState } from '../../model/state/forum'
import type { Commit } from '../commit'
import type { ForumGateway } from '../forumGateway'
import { forumChanges } from '../ingestion/pages'
import type { Receive } from '../ingestion/receive'
import { Calls, type Call } from '../io/ech/forumApi'

export function createForumCommands(model: ForumState, commit: Commit, gateway: ForumGateway, receive: Receive, onError: (error: unknown) => void) {
  const forumOf = (forumId: string) => {
    const scope = model.scopes[forumKey(forumId)]
    return scope ? Object.values(scope.entities.forums)[0] : undefined
  }
  const moderator = (forumId: string) => roleForForumSettings(forumOf(forumId)?.roles ?? [])

  async function saveForumSetting(
    forumId: string,
    call: Call,
    options?: { blobs: { hash: string; bytes: Uint8Array }[]; closeDialog: boolean },
  ) {
    if (model.operations.moderating) return
    const root = forumKey(forumId)
    const scope = model.scopes[root]
    const role = moderator(root)
    if (!scope || !role) return
    commit({ type: 'operations.patch', value: { moderating: true } })
    try {
      const api = await gateway.connect(scope.relayUrl)
      await api.append(call, options?.blobs, roleTweak(role))
      const changes = forumChanges(await gateway.readForum(scope.relayUrl))
      if (options?.closeDialog && model.dialogs.forumSettings?.forumId === root) {
        receive(changes, { type: 'dialogs.patch', value: { forumSettings: null } })
      } else {
        receive(changes)
      }
    } catch (error) {
      onError(error)
    } finally {
      commit({ type: 'operations.patch', value: { moderating: false } })
    }
  }

  return {
    openForumSettings(forumId: string) {
      if (forumOf(forumId)) commit({ type: 'dialogs.patch', value: { forumSettings: { forumId: forumKey(forumId) } } })
    },
    async setForumTitle(forumId: string, title: string) {
      const name = title.trim()
      if (!name) return
      const bytes = new TextEncoder().encode(name)
      const hash = toHex(blake2b(bytes, { dkLen: 32 }))
      await saveForumSetting(forumId, Calls.forum.set_title(hash), { blobs: [{ hash, bytes }], closeDialog: true })
    },
    async setForumPowBits(forumId: string, bits: number) {
      if (!Number.isInteger(bits) || bits < 0 || bits > 255) return
      await saveForumSetting(forumId, Calls.forum.set_pow_bits(bits))
    },
    openCreateBoard(forumId: string) {
      if (moderator(forumId)) commit({ type: 'dialogs.patch', value: { createBoard: { forumId } } })
    },
    async createBoard(forumId: string, slug: string, description: string) {
      if (model.operations.moderating) return
      const scope = model.scopes[forumKey(forumId)]
      const role = moderator(forumId)
      if (!scope || !role) return
      if (!validBoardSlug(slug)) { onError(new Error('InvalidBoardSlug')); return }
      commit({ type: 'operations.patch', value: { moderating: true } })
      try {
        const bytes = new TextEncoder().encode(description.trim())
        const hash = bytes.length ? toHex(blake2b(bytes, { dkLen: 32 })) : null
        const api = await gateway.connect(scope.relayUrl)
        await api.append(Calls.board.create(slug, hash), hash ? [{ hash, bytes }] : [], roleTweak(role))
        const data = await gateway.readForum(scope.relayUrl)
        receive(forumChanges(data), { type: 'dialogs.patch', value: { createBoard: null } })
      } catch (error) {
        onError(error)
      } finally {
        commit({ type: 'operations.patch', value: { moderating: false } })
      }
    },
  }
}
