import { createMemo } from 'solid-js'
import type { ForumScope, ForumState } from '../state/forum'
import { currentBoard, currentScope, numberKey, threadById } from './forum'

export function visibleBoardThread(scope: ForumScope, id: string): boolean {
  const thread = scope.entities.threads[id]
  if (!thread || thread.deleted) return false
  return !scope.entities.posts[scope.postIds[numberKey(thread.board, thread.number)]]?.deleted
}

export function createCollections(model: ForumState) {
  const postIds = () => {
    const id = model.page.threadId
    return id ? currentScope(model)?.threadPosts[id]?.readyIds ?? [] : []
  }
  const visiblePostIds = () => {
    const id = model.page.threadId
    return id && !threadById(model)?.deleted ? currentScope(model)?.threadPosts[id]?.visibleIds ?? [] : []
  }
  const rowIds = createMemo(() => {
    if (model.page.mode !== 'board') return []
    const scope = currentScope(model)
    const board = currentBoard(model)
    if (!scope || !board) return []
    return (scope.boardPages[board.id]?.threadIds ?? []).filter((id) => scope.entities.threads[id])
  })
  const visibleRowIds = createMemo(() => {
    const scope = currentScope(model)
    return scope ? rowIds().filter((id) => visibleBoardThread(scope, id)) : []
  })
  const catalogRowIds = createMemo(() => {
    if (model.navigation.route?.page !== 'catalog') return []
    const ids = model.preferences.showDeleted ? rowIds() : visibleRowIds()
    const scope = currentScope(model)
    if (!scope) return []
    return ids.filter((id) => {
      const thread = scope.entities.threads[id]
      if (thread.locallyHidden) return false
      const op = thread.opId ? scope.entities.posts[thread.opId] : undefined
      return op?.locallyVisible !== false
    })
  })
  const gallery = (showDeleted: boolean) => {
    const root = model.page.forumId
    if (!root) return []
    const ids = (showDeleted ? rowIds() : visibleRowIds()).flatMap((id) => {
      const value = currentScope(model)?.entities.threads[id]
      return value ? [...value.opId ? [value.opId] : [], ...value.replyIds] : []
    })
    return ids.flatMap((id) => {
      const post = model.scopes[root]?.entities.posts[id]
      return post && !post.locallyHidden ? post.media.filter((media) => !media.banned && media.meta) : []
    })
  }
  const allMedia = createMemo(() => model.gallery && model.page.mode === 'board' && model.preferences.showDeleted ? gallery(true) : [])
  const visibleMedia = createMemo(() => model.gallery && model.page.mode === 'board' && !model.preferences.showDeleted ? gallery(false) : [])

  return { postIds, visiblePostIds, rowIds, visibleRowIds, catalogRowIds, allMedia, visibleMedia }
}
