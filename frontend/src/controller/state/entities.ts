import { produce, reconcile, type SetStoreFunction } from 'solid-js/store'
import { fromHex, toHex } from '../../model/content/hex'
import { generatedImage, generatedText, type Post } from '../../model/entities/post'
import { forumKey, numberKey } from '../../model/selectors/forum'
import { initialForumScope, type ForumState } from '../../model/state/forum'
import { convertBoard } from '../convert/board'
import { decodePostContent } from '../convert/content'
import { convertForum } from '../convert/forum'
import { convertPost } from '../convert/post'
import { transactionOf } from '../convert/genesis'
import { convertThread } from '../convert/thread'
import { EntityId } from '../io/ech/protocol/entityId'
import type { EntityUpdate } from './entities.types'
import type { EntityLifecycle } from './lifecycle'
import { removePermissionDeadline } from './permissions'
import { createReferenceUpdates } from './references'
import type { PostRetentionPolicy } from './retention'
import type { createThreadPostUpdates } from './threadPosts'

function postContentKeys(post: Post | undefined): Set<string> {
  const keys = new Set([post?.textHash, post?.nameHash, post?.poll?.titleHash].flatMap((hash) => hash ? [toHex(hash)] : []))
  for (const choice of post?.poll?.choices ?? []) keys.add(toHex(choice.hash))
  return keys
}

function postAttachmentKeys(post: Post): string[] {
  const hashes = post.mediaHashes.map(toHex)
  const image = generatedImage(post.generation)
  if (image) hashes.push(toHex(image))
  return hashes
}

export function createEntityUpdates(model: ForumState, write: SetStoreFunction<ForumState>, lifecycle: EntityLifecycle, retention: PostRetentionPolicy, threadPosts: ReturnType<typeof createThreadPostUpdates>) {
  const { attach } = lifecycle
  const updateReferences = createReferenceUpdates(model, write)
  const indexContent = (root: string, id: string, previous: Set<string>, next: Set<string>) => {
    const index = model.scopes[root].contentPosts
    for (const hash of previous) {
      if (next.has(hash) || !index[hash]) continue
      write('scopes', root, 'contentPosts', hash, produce((ids) => { delete ids[id] }))
      if (!Object.keys(index[hash]).length) write('scopes', root, 'contentPosts', produce((values) => { delete values[hash] }))
    }
    for (const hash of next) if (!previous.has(hash)) write('scopes', root, 'contentPosts', hash, { [id]: true })
  }
  const indexAttachments = (root: string, id: string, previous: string[], next: string[]) => {
    const scope = model.scopes[root]
    const after = new Set(next)
    for (const hash of previous) {
      if (after.has(hash) || !scope.attachmentPosts[hash]) continue
      write('scopes', root, 'attachmentPosts', hash, produce((ids) => { delete ids[id] }))
      if (!Object.keys(scope.attachmentPosts[hash]).length) write('scopes', root, 'attachmentPosts', produce((values) => { delete values[hash] }))
    }
    const before = new Set(previous)
    for (const hash of next) if (!before.has(hash)) write('scopes', root, 'attachmentPosts', hash, { [id]: true })
  }
  const apply = (changes: EntityUpdate) => {
    const root = forumKey(changes.scope.forumId)
    const previewDependencies = changes.preview ? new Set(changes.preview.dependencies) : null
    if (!model.scopes[root]) {
      const scope = initialForumScope(root, changes.scope.relayUrl)
      write('scopes', root, scope)
    }
    if (root && model.scopes[root]) {
      const scope = model.scopes[root]
      if (scope.relayUrl !== changes.scope.relayUrl) write('scopes', root, 'relayUrl', changes.scope.relayUrl)
      const affected = new Set<string>()
      const contentHashes = new Set<string>()
      const attachmentHashes = new Set<string>()
      const changed = new Set<string>()
      for (const [hash, bytes] of changes.contents ?? []) {
        const key = toHex(fromHex(hash))
        if (scope.contents[key]) continue
        const content = bytes.slice()
        write('scopes', root, 'contents', key, content)
        const parts = decodePostContent(content)
        if (parts) write('scopes', root, 'parts', key, parts)
        contentHashes.add(key)
      }
      for (const [hash, media] of changes.attachments ?? []) {
        const key = toHex(fromHex(hash))
        if (!scope.attachments[key]) attachmentHashes.add(key)
        write('scopes', root, 'attachments', key, reconcile({ ...media }))
      }
      for (const entity of changes.forums ?? []) {
        const id = EntityId.forum()
        const current = scope.entities.forums[id]
        if (!current) write('scopes', root, 'entities', 'forums', id, attach(root, () => convertForum(entity, model, root)))
        else if (current.sequence < entity.history.length) write('scopes', root, 'entities', 'forums', id, reconcile(convertForum(entity, model, root)))
      }
      for (const entity of changes.boards ?? []) {
        const id = EntityId.board(entity.key.slug)
        const current = scope.entities.boards[id]
        if (!current) write('scopes', root, 'entities', 'boards', id, attach(root, () => convertBoard(entity, model, root)))
        else if (current.sequence < entity.history.length) write('scopes', root, 'entities', 'boards', id, reconcile(convertBoard(entity, model, root)))
        write('scopes', root, 'boardIds', entity.key.slug, id)
      }
      for (const entity of changes.threads ?? []) {
        const id = EntityId.thread(entity.key.board, Number(entity.key.number))
        const current = scope.entities.threads[id]
        if (!current) write('scopes', root, 'entities', 'threads', id, attach(root, () => convertThread(entity, model, root), id))
        else if (current.sequence < entity.history.length) write('scopes', root, 'entities', 'threads', id, reconcile(convertThread(entity, model, root)))
        const thread = scope.entities.threads[id]
        write('scopes', root, 'threadIds', numberKey(thread.board, thread.number), thread.id)
        threadPosts.ensure(root, thread.id)
      }
      const additions = new Map<string, string[]>()
      for (const entity of changes.posts ?? []) {
        const key = numberKey(entity.key.board, Number(entity.key.number))
        const id = scope.postIds[key] ?? EntityId.post(entity.key.board, Number(entity.key.number))
        previewDependencies?.add(id)
        const current = scope.entities.posts[id]
        if (current && current.sequence >= entity.history.length) { retention.track(root, id, changes.retention); continue }
        const previousHash = current?.textHash ? toHex(current.textHash) : null
        const previousContent = postContentKeys(current)
        const previousMedia = current ? postAttachmentKeys(current) : []
        const tx = transactionOf(entity.genesis, changes.transactions)
        if (!current) write('scopes', root, 'entities', 'posts', id, attach(root, () => convertPost(entity, model, root, id, tx), id))
        else write('scopes', root, 'entities', 'posts', id, reconcile(convertPost(entity, model, root, id, tx)))
        const post = scope.entities.posts[id]
        changed.add(id)
        indexContent(root, id, previousContent, postContentKeys(post))
        indexAttachments(root, id, previousMedia, postAttachmentKeys(post))
        retention.track(root, id, changes.retention)
        const nextHash = post.textHash ? toHex(post.textHash) : null
        if (!current || previousHash !== nextHash) affected.add(id)
        write('scopes', root, 'postIds', key, id)
        const threadKey = numberKey(post.board, post.threadNumber)
        const threadId = scope.threadIds[threadKey] ?? EntityId.thread(post.board, post.threadNumber)
        if (!scope.threadIds[threadKey]) write('scopes', root, 'threadIds', threadKey, threadId)
        if (!current) {
          let ids = additions.get(threadId)
          if (!ids) { ids = []; additions.set(threadId, ids) }
          ids.push(post.id)
        }
      }
      for (const hash of contentHashes) {
        for (const id of Object.keys(scope.contentPosts[hash] ?? {})) {
          changed.add(id)
          const textHash = scope.entities.posts[id]?.textHash
          if (textHash && toHex(textHash) === hash) affected.add(id)
        }
      }
      if (changes.bans !== undefined) {
        const ids = (changes.posts ?? []).map((entity) => scope.postIds[numberKey(entity.key.board, Number(entity.key.number))] ?? EntityId.post(entity.key.board, Number(entity.key.number)))
        write('scopes', root, 'postBans', produce((values) => {
          for (const id of ids) delete values[id]
          for (const [id, ban] of changes.bans ?? []) {
            const known = values[id]
            if (!known) values[id] = [ban]
            else if (!known.includes(ban)) known.push(ban)
          }
        }))
      }
      for (const hash of attachmentHashes) for (const id of Object.keys(scope.attachmentPosts[hash] ?? {})) changed.add(id)
      for (const [id, choices] of changes.myVotes ?? []) {
        if (scope.entities.posts[id] && !scope.myVotes[id]) {
          write('scopes', root, 'myVotes', id, choices)
        }
      }
      threadPosts.apply(root, additions, changed)
      updateReferences(root, affected)
      if (changes.feed) {
        const { boardId, threadIds, next, append } = changes.feed
        const previous = append ? scope.boardPages[boardId]?.threadIds ?? [] : []
        const ids = [...new Set([...previous, ...threadIds])]
        write('scopes', root, 'boardPages', boardId, { threadIds: ids, next })
        if (model.navigation.route?.page === 'board' && model.page.forumId === root && model.page.boardId === boardId) {
          const slug = scope.entities.boards[boardId]?.slug
          if (slug) write('scopes', root, 'boardViews', slug, { threadIds: ids.slice(), next })
        }
      }
      if (changes.loadedThread) {
        const id = changes.loadedThread
        write('scopes', root, 'loadedThreads', id, true)
        const thread = scope.entities.threads[id]
        const retained = model.retainedThread
        if (thread && model.page.forumId === root && model.page.threadId === id && (retained?.forumId !== root || retained.threadId !== id)) {
          write('retainedThread', { forumId: root, threadId: id, slug: thread.board, number: thread.number })
        }
      }
    }
    if (changes.preview) write('previews', changes.preview.id, { ...changes.preview, dependencies: [...previewDependencies!] })
  }

  const remove = (root: string, ids: string[]) => {
    const scope = model.scopes[root]
    const threads = new Set<string>()
    for (const id of ids) {
      const post = scope.entities.posts[id]
      if (!post) continue
      const thread = scope.threadIds[numberKey(post.board, post.threadNumber)]
      if (thread) threads.add(thread)
      indexContent(root, id, postContentKeys(post), new Set())
      indexAttachments(root, id, postAttachmentKeys(post), [])
      write('scopes', root, 'postIds', produce((values) => { delete values[numberKey(post.board, post.number)] }))
      write('scopes', root, 'entities', 'posts', produce((posts) => { delete posts[id] }))
      write('scopes', root, 'myReactions', produce((reactions) => { delete reactions[id] }))
      write('scopes', root, 'myVotes', produce((votes) => { delete votes[id] }))
      write('scopes', root, 'pendingReactions', produce((reactions) => { delete reactions[id] }))
      write('scopes', root, 'postBans', produce((bans) => { delete bans[id] }))
      lifecycle.releaseEntity(root, id)
      removePermissionDeadline(model, write, root, id)
    }
    const removed = new Set(ids)
    for (const thread of threads) threadPosts.remove(root, thread, removed)
    updateReferences(root, ids)
  }
  const removeScope = (root: string) => {
    const scope = model.scopes[root]
    if (!scope) return
    updateReferences(root, Object.keys(scope.entities.posts), true)
    lifecycle.releaseScope(root)
    write('scopes', produce((scopes) => { delete scopes[root] }))
    if (model.retainedThread?.forumId === root) write('retainedThread', null)
  }
  const reset = () => {
    for (const root of Object.keys(model.scopes)) {
      const scope = model.scopes[root]
      if (!scope) continue
      const feeds = Object.values(scope.boardViews)
      const retained = model.retainedThread?.forumId === root ? model.retainedThread.threadId : null
      if (feeds.length || retained) {
        const threadIds = new Set(feeds.flatMap((feed) => feed.threadIds))
        if (retained) threadIds.add(retained)
        const posts = new Set<string>()
        const contents = new Set<string>()
        const attachments = new Set<string>()
        for (const board of Object.values(scope.entities.boards)) {
          if (board.descriptionHash) contents.add(toHex(board.descriptionHash))
          for (const hash of board.reactions) attachments.add(toHex(hash))
        }
        for (const forum of Object.values(scope.entities.forums)) {
          if (forum.titleHash) contents.add(toHex(forum.titleHash))
        }
        for (const id of threadIds) {
          const thread = scope.entities.threads[id]
          if (!thread) continue
          if (thread.topicHash) contents.add(toHex(thread.topicHash))
          const postIds = id === retained ? scope.threadPosts[id]?.ids ?? []
            : [thread.number, ...thread.lastPosts].map((number) => scope.postIds[numberKey(thread.board, number)])
          for (const postId of postIds) {
            const post = scope.entities.posts[postId]
            if (!post) continue
            posts.add(postId)
            for (const hash of postContentKeys(post)) contents.add(hash)
            const text = generatedText(post.generation)
            if (text) contents.add(toHex(text))
            for (const hash of postAttachmentKeys(post)) attachments.add(hash)
          }
        }
        remove(root, Object.keys(scope.entities.posts).filter((id) => !posts.has(id)))
        const discarded = Object.keys(scope.entities.threads).filter((id) => !threadIds.has(id))
        for (const id of discarded) lifecycle.releaseEntity(root, id)
        write('scopes', root, 'entities', 'threads', produce((values) => {
          for (const id of discarded) delete values[id]
        }))
        for (const key of ['threadPosts', 'contents', 'parts', 'attachments'] as const) {
          const kept = key === 'threadPosts' ? threadIds : key === 'attachments' ? attachments : contents
          write('scopes', root, key, produce((values) => {
            for (const id of Object.keys(values)) if (!kept.has(id)) delete values[id]
          }))
        }
        write('scopes', root, 'threadIds', produce((values) => {
          for (const [key, id] of Object.entries(values)) if (!threadIds.has(id)) delete values[key]
        }))
        write('scopes', root, 'postLifetime', 'retained', produce((values) => {
          for (const id of Object.keys(values)) if (!posts.has(id)) delete values[id]
        }))
        write('scopes', root, 'postLifetime', 'temporary', reconcile({}))
        write('scopes', root, 'pendingReactions', reconcile({}))
        write('scopes', root, 'boardPages', reconcile({}))
        write('scopes', root, 'loadedThreads', reconcile(retained ? { [retained]: true } : {}))
        continue
      }
      updateReferences(root, Object.keys(scope.entities.posts), true)
      lifecycle.releaseScope(root)
      const fresh = initialForumScope(root, scope.relayUrl)
      write('scopes', root, reconcile({ ...fresh, entities: { ...fresh.entities, forums: scope.entities.forums, boards: scope.entities.boards } }))
    }
  }
  return { apply, remove, removeScope, reset }
}
