import { toHex } from '../content/hex'
import { optionalIdentityKey } from '../rules/identity'
import { numberKey, scopeModerators } from '../selectors/forum'
import type { ForumState } from '../state/forum'
import { rolesFor } from './roles'

export function threadFields(model: ForumState, root: string, id: string) {
  const scope = () => model.scopes[root]
  const thread = () => scope().entities.threads[id]
  const op = () => {
    const id = thread().opId
    return id ? scope().entities.posts[id] : null
  }
  return {
    moderation: () => ({
      ...scopeModerators(scope(), scope().boardIds[thread().board]),
      thread_mods: thread().moderators,
      thread_admin: thread().admin,
    }),
    roles: () => rolesFor(scope(), scope().boardIds[thread().board], id),
    opId: () => scope().postIds[numberKey(thread().board, thread().number)] ?? null,
    replyIds: () => {
      const limit = model.preferences.previewReplies
      if (limit === 0) return []
      return thread().lastPosts.flatMap((number) => {
        const id = scope().postIds[numberKey(thread().board, number)]
        const post = scope().entities.posts[id]
        return post?.locallyVisible && (model.preferences.showDeleted || !post.deleted) ? [id] : []
      }).slice(-limit)
    },
    topic: () => {
      const hash = thread().topicHash
      const bytes = hash ? scope().contents[toHex(hash)] : null
      return bytes ? new TextDecoder().decode(bytes) : ''
    },
    title: () => {
      const topic = thread().topic
      if (topic) return topic
      const post = op()
      return post && !post.locallyHidden ? post.plain.split('\n').find((line) => line.trim()) ?? '' : ''
    },
    locallyHidden: () => model.preferences.hiddenThreads.includes(id),
    isPinned: () => thread().pinned || (scope().entities.boards[scope().boardIds[thread().board]]?.pinned.includes(thread().number) ?? false),
    opAdmin: () => optionalIdentityKey(thread().admin) !== null && optionalIdentityKey(thread().admin) === op()?.author,
    skipped: () => {
      const deleted = model.preferences.showDeleted ? 0 : thread().deletedCount
      return Math.max(0, thread().postCount - deleted - 1 - thread().replyIds.length)
    },
  }
}
