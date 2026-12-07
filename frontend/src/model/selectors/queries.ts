import { createMemo, mapArray, type Accessor } from 'solid-js'
import { toHex } from '../content/hex'
import { postText, type PostText, type PostTextLocale } from '../content/postText'
import { partsToPlainText, type RefContext } from '../content/posts'
import { secretKey } from '../content/secrets'
import type { MediaReference } from '../entities/media'
import type { Post } from '../entities/post'
import type { PostReference } from '../entities/postReference'
import type { ForumState } from '../state/forum'
import type { BoardInfo } from '../state/navigation'
import type { StaticInfo } from '../state/page'
import { createCollections } from './collections'
import { currentBoard, currentScope, forumKey, numberKey, referenceKey, scopeModerators, threadById, threadModerators } from './forum'

export interface ThreadSearchMatch {
  postId: string
  start: number
  end: number
}

export function createQueries(model: ForumState) {
  const collections = createCollections(model)
  const get = (id: string, root = model.page.forumId): Post | undefined => root ? model.scopes[forumKey(root)]?.entities.posts[id] : undefined
  const visibleMedia = (root: string, reference: MediaReference) => {
    const post = get(reference.postId, root)
    if (post?.locallyHidden) return undefined
    return post?.media.find((item) => item.hash === reference.hash && !item.banned && item.meta)
  }
  const audioMedia = (root: string, reference: MediaReference) => {
    const media = visibleMedia(root, reference)
    return media?.meta?.kind.type === 'audio' ? media : undefined
  }
  const audioPlaylist = (forumId: string, threadId: string) => {
    const root = forumKey(forumId)
    const scope = model.scopes[root]
    const list = scope?.threadPosts[threadId]
    if (!scope || !list) return []
    const media = model.preferences.showDeleted ? list.media : list.visibleMedia
    return media.filter((reference) => scope.attachments[reference.hash]?.kind.type === 'audio' && audioMedia(root, reference))
  }
  const activeAudioPlaylist = () => {
    const audio = model.audio
    return audio ? audioPlaylist(audio.forumId, audio.threadId) : []
  }
  const postId = (board: string, number: number, root: string) => model.scopes[forumKey(root)]?.postIds[numberKey(board, number)]
  const containsPost = (root: string, threadId: string, id: string) => {
    const scope = model.scopes[forumKey(root)]
    const post = scope?.entities.posts[id]
    return !!post && scope.threadIds[numberKey(post.board, post.threadNumber)] === threadId
  }
  const forumHost = (root: string) => {
    const forum = model.navigation.forums.find((entry) => forumKey(entry.forumId) === root)
    return forum ? new URL(forum.relayUrl).host : null
  }
  const postRefContext = (root: string, post: Post, locale: PostTextLocale): RefContext => ({
    forumId: root,
    board: post.board,
    forumHost,
    secretPlaceholder: locale.secret,
    secretParts(secret) {
      return post.author === null ? null : model.resources.secrets[secretKey(root, post.author, secret)]?.parts ?? null
    },
    replySuffix(reply) {
      const targetRoot = forumKey(toHex(reply.forum))
      const id = postId(reply.board, reply.post, targetRoot)
      return id && containsPost(root, post.threadId, id) && get(id, targetRoot)?.mine ? ` ${locale.you}` : ''
    },
  })
  const boardsOf = (forumId: string): BoardInfo[] => {
    const scope = model.scopes[forumKey(forumId)]
    return scope ? Object.values(scope.entities.boards).map((board) => ({ slug: board.slug, id: board.id, title: board.description, count: board.postCount })).sort((left, right) => right.count - left.count) : []
  }
  const boards = (): BoardInfo[] => {
    const root = model.navigation.context?.forumId
    return root ? boardsOf(root) : []
  }
  const forumObjectOf = (forumId: string) => {
    const scope = model.scopes[forumKey(forumId)]
    return scope ? Object.values(scope.entities.forums)[0] ?? null : null
  }
  const info = createMemo((): StaticInfo | null => {
    const scope = currentScope(model)
    const board = currentBoard(model)
    const forum = scope ? Object.values(scope.entities.forums)[0] : null
    if (!scope || !board || !forum) return null
    return { relayUrl: scope.relayUrl, forumId: scope.root, forumEntityId: forum.id, boardId: board.id, moderators: scopeModerators(scope, board.id, model.page.threadId), boardReactions: board.reactions }
  })
  const roles = () => {
    const scope = currentScope(model)
    const board = currentBoard(model)
    return scope ? threadById(model)?.roles ?? board?.roles ?? Object.values(scope.entities.forums)[0]?.roles ?? [] : []
  }
  const previewPost = (id: number) => {
    const preview = model.previews[id]
    if (!preview) return undefined
    const scope = model.scopes[preview.forumId]
    const post = scope?.entities.posts[preview.postId]
    return post && scope.entities.boards[scope.boardIds[post.board]] && scope.entities.threads[post.threadId] ? post : undefined
  }
  const postsOf = (showDeleted: boolean) => showDeleted ? collections.postIds() : collections.visiblePostIds()
  const searchThread = (query: Accessor<string>, locale: Accessor<PostTextLocale>, expanded: (id: string) => boolean, enabled: Accessor<boolean>) => {
    const pattern = createMemo(() => {
      const text = query().trim()
      if (text) return new RegExp(text.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'giu')
    })
    const hasQuery = createMemo(() => enabled() && !!pattern())
    const rows = mapArray(
      () => hasQuery() && model.page.mode === 'thread' ? postsOf(model.preferences.showDeleted).slice() : [],
      (id) => {
        const layout = createMemo<PostText | undefined>(() => {
          const scope = currentScope(model)
          const post = scope?.entities.posts[id]
          if (scope && post) {
            const labels = locale()
            return postText(post, labels, expanded(id), postRefContext(scope.root, post, labels))
          }
        })
        const matches = createMemo(() => {
          const text = layout()?.plain
          const needle = pattern()
          if (!text || !needle) return []
          return Array.from(text.matchAll(needle), (match): ThreadSearchMatch => ({
            postId: id, start: match.index, end: match.index + match[0].length,
          }))
        })
        return { id, layout, matches }
      },
    )
    const byId = createMemo(() => new Map(rows().map((row) => [row.id, row.layout])))
    return {
      textOf: (id: string) => byId().get(id)?.(),
      matches: createMemo(() => rows().flatMap((row) => row.matches())),
    }
  }
  return {
    boards, boardsOf, info, get, roles, previewPost, audioMedia,
    postId,
    postRefContext,
    textOfPost: (post: Post, locale: PostTextLocale, expanded: boolean) => postText(post, locale, expanded),
    forumObject() {
      const root = model.navigation.context?.forumId
      return root ? forumObjectOf(root) : null
    },
    forumObjectOf,
    galleryCollection() {
      const empty = { items: [] as MediaReference[], index: -1, revision: 0 }
      const selected = model.gallery
      if (!selected) return empty
      const scope = model.scopes[selected.forumId]
      const post = scope?.entities.posts[selected.postId]
      if (!scope || !post || post.locallyHidden || !post.media.some((item) => item.hash === selected.hash && !item.banned && item.meta)) return empty
      const showDeleted = model.preferences.showDeleted
      if (selected.forumId === model.page.forumId && model.page.mode === 'thread' && post.threadId === model.page.threadId) {
        const list = scope.threadPosts[post.threadId]
        const position = list?.positions[post.id]
        if (position && (showDeleted || !scope.entities.threads[post.threadId]?.deleted)) {
          const previous = position.position ? list.positions[list.ids[position.position - 1]] : null
          const items = showDeleted ? list.media : list.visibleMedia
          const start = (showDeleted ? previous?.mediaCount : previous?.visibleMediaCount) ?? 0
          const end = showDeleted ? position.mediaCount : position.visibleMediaCount
          for (let index = start; index < end; index++) if (items[index].hash === selected.hash) return { items, index, revision: list.mediaRevision }
        }
      }
      if (selected.forumId === model.page.forumId && model.page.mode === 'board') {
        const media = showDeleted ? collections.allMedia() : collections.visibleMedia()
        const index = media.findIndex((item) => item.postId === selected.postId && item.hash === selected.hash)
        if (index >= 0) return { items: media.map(({ postId, hash }) => ({ postId, hash })), index, revision: 0 }
      }
      return { items: [{ postId: selected.postId, hash: selected.hash }], index: 0, revision: 0 }
    },
    galleryMedia(reference: MediaReference | undefined) {
      const selected = model.gallery
      return selected && reference ? visibleMedia(selected.forumId, reference) : undefined
    },
    galleryInterruptsAudio() {
      const selected = model.gallery
      const kind = selected && visibleMedia(selected.forumId, selected)?.meta?.kind.type
      return kind === 'video' || kind === 'audio'
    },
    audioTrack() {
      const audio = model.audio
      return audio ? audioMedia(audio.forumId, audio) : undefined
    },
    audioPlaylist,
    audioHasAdjacentTracks: () => activeAudioPlaylist().length > 1,
    adjacentAudioTrack(direction: -1 | 1) {
      const current = model.audio
      if (!current) return undefined
      const tracks = activeAudioPlaylist()
      if (tracks.length === 0) return undefined
      const index = tracks.findIndex((track) => track.postId === current.postId && track.hash === current.hash)
      if (index < 0) return direction === 1 ? tracks[0] : tracks[tracks.length - 1]
      return tracks[(index + direction + tracks.length) % tracks.length]
    },
    forumModeratorsOf(forumId: string) {
      const scope = model.scopes[forumKey(forumId)]
      return scope ? scopeModerators(scope, '') : null
    },
    postsOf,
    searchThread,
    rowIds: (showDeleted: boolean) => showDeleted ? collections.rowIds() : collections.visibleRowIds(),
    catalogRowIds: collections.catalogRowIds,
    catalogText(post: Post, secretPlaceholder: string, spoilerPlaceholder: string) {
      const forumId = model.page.forumId
      if (!forumId) return ''
      return partsToPlainText(post.parts, false, { forumId, board: post.board, forumHost, secretPlaceholder, spoilerPlaceholder }).trim()
    },
    boardObject: () => currentBoard(model),
    threadObject: (id?: string) => threadById(model, id),
    threadId: () => model.page.threadId,
    threadNumber: () => threadById(model)?.number ?? null,
    opId: () => threadById(model)?.opId ?? null,
    page: () => {
      const scope = currentScope(model), thread = threadById(model)
      return scope && thread && scope.loadedThreads[thread.id] ? thread : null
    },
    boardInfo: () => {
      const scope = currentScope(model), board = currentBoard(model)
      return scope && board && scope.boardPages[board.id] ? board : null
    },
    threadTitle: () => threadById(model)?.title ?? '',
    pinnedNumbers: () => currentBoard(model)?.pinned ?? [],
    isThreadPinned: (id: string) => threadById(model, id)?.isPinned ?? false,
    boardModerators: () => currentBoard(model)?.moderators ?? [],
    boardModeratorsOf: (id: string) => currentScope(model)?.entities.boards[id]?.moderators ?? [],
    moderatorsOf: (id: string) => threadModerators(model, id),
    rolesForThread: (id: string) => {
      const scope = currentScope(model), thread = threadById(model, id)
      const boardId = thread ? scope?.boardIds[thread.board] : model.page.boardId
      return scope && boardId ? (thread?.roles ?? scope.entities.boards[boardId]?.roles ?? []).filter((role) => role.kind === 'thread_admin' || role.kind === 'thread_mod') : []
    },
    referencesTo: (id: string, root = model.page.forumId): readonly PostReference[] => {
      const post = get(id, root)
      return root && post ? model.references[referenceKey(root, numberKey(post.board, post.number))]?.items ?? [] : []
    },
    ordinalOf: (id: string) => model.page.mode === 'thread' && model.page.threadId ? currentScope(model)?.threadPosts[model.page.threadId]?.positions[id]?.ordinal ?? null : null,
    threadPosts: () => model.page.threadId ? currentScope(model)?.threadPosts[model.page.threadId] : undefined,
    postVisible: (id: string, showDeleted: boolean) => {
      const scope = currentScope(model), post = scope?.entities.posts[id]
      return !!scope && !!post && post.locallyVisible && post.threadId === model.page.threadId && (showDeleted || !post.deleted && !scope.entities.threads[post.threadId]?.deleted)
    },
    containsPost,
    resyncSeq: () => model.page.resyncSequence,
    loadingMoreThreads: () => model.page.loadingMore,
    previewContext(id: number) {
      const preview = model.previews[id], post = previewPost(id)
      const scope = preview ? model.scopes[preview.forumId] : null
      if (!scope || !post) return null
      return { relayUrl: scope.relayUrl, forumId: scope.root, boardId: scope.boardIds[post.board], slug: post.board, thread: scope.entities.threads[post.threadId] }
    },
    forumEntityId(relayUrl: string) {
      const scope = Object.values(model.scopes).find((scope) => scope.relayUrl === relayUrl)
      return scope ? Object.values(scope.entities.forums)[0]?.id ?? null : null
    },
    relayUrl(root: string) {
      const key = forumKey(root)
      return model.scopes[key]?.relayUrl ?? model.navigation.forums.find((forum) => forum.forumId === key)?.relayUrl ?? null
    },
  }
}

export type ForumQueries = ReturnType<typeof createQueries>
