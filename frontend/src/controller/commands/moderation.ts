import { blake2b } from '@noble/hashes/blake2'
import { forumKey } from '../../model/selectors/forum'
import { ownIdentities } from '../../model/selectors/identities'
import type { ForumState } from '../../model/state/forum'
import { resourceKey } from '../../model/state/resources'
import type { Commit } from '../commit'
import type { PostPartInput } from '../io/ech/protocol/types'
import { serializePostParts } from '../io/ech/protocol/types'
import type { EntityUpdate } from '../state/entities.types'

import { toHex } from '../../model/content/hex'
import type { Post } from '../../model/entities/post'
import { RequestError } from '../../model/errors'
import type { BanScope } from '../../model/rules/permissions'
import {
  roleForBan,
  roleForBoardCore,
  roleForBoardSoft,
  roleForPostAction,
  roleForThreadAction,
  roleForThreadAdminMgmt,
  SELF_MOD_WINDOW_MS,
} from '../../model/rules/permissions'
import type { RoleOption } from '../../model/rules/roles'
import { roleTweak, signable } from '../../model/rules/roles'
import { finalizeParts, parseBbCode } from '../content/bbcode'
import { makePostResolver } from '../content/postResolver'
import { txSender } from '../convert/genesis'

import type { ForumGateway } from '../forumGateway'
import { postCardChanges } from '../ingestion/pages'
import type { Receive } from '../ingestion/receive'
import { Calls, type Call } from '../io/ech/forumApi'
import { EntityId } from '../io/ech/protocol/entityId'

export interface ModEnv {
  receive: (changes: EntityUpdate) => void
  forumId: string
  relayUrl: string
  boardId: string
  slug: string
  threadNumber: (threadId: string) => number | null
  roles: RoleOption[]
  rolesForThread: (threadId: string) => RoleOption[]
  onPostContent?: (hashHex: string, blob: Uint8Array) => void
}

type PostModAction = 'delete' | 'restore'
type ThreadModAction = 'close' | 'open' | 'delete' | 'restore'
export type BoardSelectionAction =
  | { kind: 'delete' }
  | { kind: 'ban' | 'deleteBan'; scope: BanScope; durationMs: number; reason: string }

export type PostSelectionAction = BoardSelectionAction | { kind: 'restore' }

type SelectionCall = { role: RoleOption; call: Call }

const text = new TextEncoder()

function hashOf(value: string): Uint8Array {
  return blake2b(text.encode(value), { dkLen: 32 })
}

function senderEsid(post: Post): string {
  if (post.author === null) throw new Error('post has no identity')
  return post.author
}

function postNumber(post: Post): number {
  return post.number
}

export function createModActions(getEnv: () => ModEnv, model: ForumState, commit: Commit, gateway: ForumGateway, onError: (error: unknown) => void, receive: Receive) {
  const busy = () => model.operations.moderating
  const setBusy = (moderating: boolean) => commit({ type: 'operations.patch', value: { moderating } })

  const runAction = async (fn: () => Promise<void>) => {
    if (busy()) return
    setBusy(true)
    try {
      await fn()
    } catch (error) {
      onError(error)
    } finally {
      setBusy(false)
    }
  }

  const roleForPost = (post: Post, env: ModEnv, action: 'edit' | 'delete' | 'restore' | 'ban_media' | 'unban_media'): RoleOption => {
    const scope = model.scopes[forumKey(env.forumId)]
    const restored = scope ? ownIdentities(scope).find((identity) => identity.esidHex === post.author) : undefined
    const ageMs = Date.now() - post.createdAt
    if (restored && ageMs <= SELF_MOD_WINDOW_MS) {
      return { kind: 'author', labelKey: 'roles.author', esidHex: restored.esidHex, tweak: restored.tweak }
    }
    const role = roleForPostAction(action, env.roles)
    if (!signable(role)) throw new Error('no role for post action')
    return role
  }

  const submit = async (env: Pick<ModEnv, 'relayUrl'>, role: RoleOption, call: Call, blobs: { hash: string; bytes: Uint8Array }[] = []) => {
    const api = await gateway.connect(env.relayUrl)
    await api.append(call, blobs, roleTweak(role))
  }

  const threadNumberOf = (env: ModEnv, threadId: string): number => {
    const value = env.threadNumber(threadId)
    if (value === null) throw new Error('thread is not loaded')
    return value
  }

  const postId = (env: ModEnv, _threadId: string, post: Post): string =>
    EntityId.post(env.slug, postNumber(post))

  const runPostDelete = (post: Post, action: PostModAction, threadId: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForPost(post, env, action)
      await submit(env, role, Calls.post.set_deleted(postId(env, threadId, post), action === 'delete'))
    })

  const runPostEdit = async (
    post: Post,
    threadId: string,
    value: string,
    secretRefs?: Map<number, PostPartInput>,
  ) => {
    let saved = false
    await runAction(async () => {
      const env = getEnv()
      const role = roleForPost(post, env, 'edit')
      const parsed = await parseBbCode(
        value,
        makePostResolver({ model, gateway, forumId: env.forumId, boardId: env.boardId, slug: env.slug, relayUrl: env.relayUrl, receive: env.receive }),
      )
      const api = await gateway.connect(env.relayUrl)
      const secret = api.identity.secret(api.root, roleTweak(role))
      const parts = await finalizeParts(parsed, secret, secretRefs)
      const blob = parts.length > 0 ? serializePostParts(parts) : null
      const hash = blob ? toHex(blake2b(blob, { dkLen: 32 })) : null
      await api.append(
        Calls.post.set_text(postId(env, threadId, post), hash),
        blob && hash ? [{ hash, bytes: blob }] : [],
        roleTweak(role),
      )
      if (blob && hash) env.onPostContent?.(hash, blob)
      saved = true
    })
    return saved
  }

  const runPostBanMedia = (post: Post, threadId: string, hashes: Uint8Array[]) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForPost(post, env, 'ban_media')
      await submit(env, role, Calls.post.ban_media(postId(env, threadId, post), hashes.map(toHex)))
    })

  const runPostUnbanMedia = (post: Post, threadId: string, hashes: Uint8Array[]) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForPost(post, env, 'unban_media')
      await submit(env, role, Calls.post.unban_media(postId(env, threadId, post), hashes.map(toHex)))
    })

  const reasonOf = (reason: string) => {
    if (!reason) return { hash: null, blobs: [] }
    const hash = toHex(hashOf(reason))
    return { hash, blobs: [{ hash, bytes: text.encode(reason) }] }
  }

  const banTarget = (env: Pick<ModEnv, 'boardId'>, scope: BanScope, threadId: string, target: string, author: string, reason: string | null, expires: bigint | null) =>
    scope === 'forum'
      ? Calls.forum.ban(target, author, reason, expires)
      : scope === 'board'
        ? Calls.board.ban(env.boardId, target, author, reason, expires)
        : Calls.thread.ban(threadId, target, author, reason, expires)

  function expiresOf(durationMs: number): bigint | null {
    return durationMs > 0 ? BigInt(Date.now() + durationMs) : null
  }

  const runBanTxid = (txid: string, threadId: string, scope: BanScope, durationMs: number, reason: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBan(scope, env.roles)
      if (!signable(role)) throw new Error(`no role for ${scope} ban`)
      const target = txid.trim().replace(/^0x/i, '').toLowerCase()
      if (!/^[0-9a-f]{64}$/.test(target)) throw new Error('invalid txid')
      const api = await gateway.connect(env.relayUrl)
      const tx = (await api.transactions([target])).get(target)?.tx
      if (!tx) throw new Error('transaction not found')
      const author = txSender(tx)
      if (author === null) throw new Error('transaction has no user author')
      const reasonValue = reasonOf(reason)
      await submit(env, role, banTarget(env, scope, threadId, target, author, reasonValue.hash, expiresOf(durationMs)), reasonValue.blobs)
    })

  const runUnban = (target: string, author: string, scope: BanScope, id: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBan(scope, env.roles)
      if (!signable(role)) throw new Error(`no role for ${scope} unban`)
      const call =
        scope === 'forum'
          ? Calls.forum.unban(target, author)
          : scope === 'board'
            ? Calls.board.unban(id, target, author)
            : Calls.thread.unban(id, target, author)
      await submit(env, role, call)
    })

  const batch = async (
    posts: Post[],
    _threadId: string,
    onProgress: ((done: number, total: number) => void) | undefined,
    call: (post: Post) => Call,
    role: RoleOption | null,
    blobs: { hash: string; bytes: Uint8Array }[] = [],
  ) => {
    const env = getEnv()
    if (!signable(role)) throw new Error('no role for batch action')
    let done = 0
    for (const post of posts) {
      await submit(env, role, call(post), blobs)
      done += 1
      onProgress?.(done, posts.length)
    }
  }

  const runBatchPostDelete = (posts: Post[], threadId: string, onProgress?: (done: number, total: number) => void) => {
    const env = getEnv()
    const targets = posts.filter((post) => !post.deleted)
    threadNumberOf(env, threadId)
    return batch(
      targets,
      threadId,
      onProgress,
      (post) => Calls.post.set_deleted(postId(env, threadId, post), true),
      roleForPostAction('delete', env.roles),
    )
  }

  const runBatchPostRestore = (posts: Post[], threadId: string, onProgress?: (done: number, total: number) => void) => {
    const env = getEnv()
    const targets = posts.filter((post) => post.deleted)
    threadNumberOf(env, threadId)
    return batch(
      targets,
      threadId,
      onProgress,
      (post) => Calls.post.set_deleted(postId(env, threadId, post), false),
      roleForPostAction('restore', env.roles),
    )
  }

  const runBatchBan = (
    posts: Post[],
    threadId: string,
    scope: BanScope,
    durationMs: number,
    reason: string,
    onProgress?: (done: number, total: number) => void,
  ) => {
    const env = getEnv()
    const role = roleForBan(scope, env.roles)
    const seen = new Set<string>()
    const targets = posts.filter((post) => {
      const target = post.author
      if (target === null || seen.has(target)) return false
      seen.add(target)
      return true
    })
    const reasonValue = reasonOf(reason)
    return batch(
      targets,
      threadId,
      onProgress,
      (post) => banTarget(env, scope, threadId, toHex(post.txid), senderEsid(post), reasonValue.hash, expiresOf(durationMs)),
      role,
      reasonValue.blobs,
    )
  }

  const threadCall = (threadId: string, action: ThreadModAction) =>
    action === 'close'
      ? Calls.thread.set_closed(threadId, true)
      : action === 'open'
        ? Calls.thread.set_closed(threadId, false)
        : Calls.thread.set_deleted(threadId, action === 'delete')

  const runThreadAction = (action: ThreadModAction, threadId: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction(action, env.rolesForThread(threadId))
      if (!signable(role)) throw new Error(`no role for ${action}`)
      await submit(env, role, threadCall(threadId, action))
    })

  const submitSelection = async (
    env: Pick<ModEnv, 'relayUrl'>,
    bans: SelectionCall[],
    changes: SelectionCall[],
    blobs: ReturnType<typeof reasonOf>['blobs'],
  ) => {
    const total = bans.length + changes.length
    if (!total) return
    let done = 0
    const reportProgress = () => commit({ type: 'operations.patch', value: { selectionProgress: { done, total } } })
    reportProgress()
    try {
      for (const { role, call } of bans) {
        try {
          await submit(env, role, call, blobs)
        } catch (error) {
          if (!(error instanceof RequestError && error.detail.code === 'AlreadyBanned')) throw error
        }
        done++
        reportProgress()
      }
      for (const { role, call } of changes) {
        try {
          await submit(env, role, call)
        } catch (error) {
          if (!(error instanceof RequestError && error.detail.code === 'NoChange')) throw error
        }
        done++
        reportProgress()
      }
    } finally {
      commit({ type: 'operations.patch', value: { selectionProgress: null } })
    }
  }

  const runBoardSelection = async (
    forumId: string,
    boardId: string,
    ids: readonly string[],
    action: BoardSelectionAction,
  ): Promise<boolean> => {
    if (model.operations.selectionProgress || !ids.length) return false
    let completed = false
    await runAction(async () => {
      const scope = model.scopes[forumKey(forumId)]
      const board = scope?.entities.boards[boardId]
      if (!scope || !board) throw new Error('board is not loaded')
      const env = { boardId, relayUrl: scope.relayUrl }
      const threads = ids.map((id) => {
        const thread = scope.entities.threads[id]
        if (!thread || thread.board !== board.slug) throw new Error('thread is not loaded on this board')
        return thread
      })

      const deletions = action.kind === 'ban' ? [] : threads.filter((thread) => !thread.deleted).map((thread) => {
        const role = roleForThreadAction('delete', thread.roles)
        if (!role) throw new Error('no role for thread deletion')
        return { role, call: threadCall(thread.id, 'delete') }
      })
      const bans: SelectionCall[] = []
      const reason = reasonOf(action.kind === 'delete' ? '' : action.reason)
      if (action.kind !== 'delete') {
        const expires = expiresOf(action.durationMs)
        for (const thread of threads) {
          const post = thread.opId ? scope.entities.posts[thread.opId] : undefined
          if (!post || post.author === null) throw new Error('thread author is unavailable')
          const role = roleForBan(action.scope, action.scope === 'thread' ? thread.roles : board.roles)
          if (!role) throw new Error(`no role for ${action.scope} ban`)
          bans.push({ role, call: banTarget(env, action.scope, thread.id, toHex(post.txid), post.author, reason.hash, expires) })
        }
      }

      await submitSelection(env, bans, deletions, reason.blobs)
      completed = true
    })
    return completed
  }

  const runPostSelection = async (forumId: string, ids: readonly string[], action: PostSelectionAction): Promise<boolean> => {
    if (model.operations.selectionProgress || !ids.length) return false
    let completed = false
    await runAction(async () => {
      const root = forumKey(forumId)
      const scope = model.scopes[root]
      if (!scope) throw new Error('forum is not loaded')
      const bans: SelectionCall[] = []
      const changes: SelectionCall[] = []
      const ban = action.kind === 'ban' || action.kind === 'deleteBan' ? action : null
      const reason = reasonOf(ban?.reason ?? '')
      const expires = ban ? expiresOf(ban.durationMs) : null
      const restore = action.kind === 'restore'
      for (const id of ids) {
        const post = scope.entities.posts[id]
        const thread = post && scope.entities.threads[post.threadId]
        if (!thread) throw new Error('post or thread is not loaded')
        if (ban) {
          const role = roleForBan(ban.scope, thread.roles)
          if (!role) throw new Error(`no role for ${ban.scope} ban`)
          const boardId = EntityId.board(post.board)
          bans.push({ role, call: banTarget({ boardId }, ban.scope, thread.id, toHex(post.txid), senderEsid(post), reason.hash, expires) })
        }
        if (action.kind === 'ban' || post.hidden !== restore) continue
        const operation = restore ? 'restore' : 'delete'
        const role = roleForPostAction(operation, thread.roles)
        if (!role) throw new Error(`no role for post ${operation}`)
        if (post.op && thread.deleted === restore) {
          changes.push({ role, call: threadCall(thread.id, operation) })
        }
        if ((!post.op || restore) && post.deleted === restore) {
          changes.push({ role, call: Calls.post.set_deleted(post.id, !restore) })
        }
      }

      const visible = () => model.page.mode === 'transactions' && model.page.forumId === root
      try {
        await submitSelection(scope, bans, changes, reason.blobs)
        completed = true
      } finally {
        if (visible() && (bans.length || changes.length)) {
          try {
            const api = await gateway.connect(scope.relayUrl)
            const batchSize = 20
            for (let offset = 0; visible() && offset < ids.length; offset += batchSize) {
              const cards = await gateway.readPostCards(api, ids.slice(offset, offset + batchSize))
              if (visible()) receive(postCardChanges(cards))
            }
          } catch (error) {
            onError(error)
          }
        }
      }
    })
    return completed
  }

  const runThreadCloseDelete = (threadId: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction('delete', env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for close/delete')
      await submit(env, role, threadCall(threadId, 'close'))
      await submit(env, role, threadCall(threadId, 'delete'))
    })

  const runThreadEditTopic = (threadId: string, topic: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction('edit_topic', env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for edit_topic')
      const value = topic.trim()
      const hash = value ? toHex(hashOf(value)) : null
      await submit(env, role, Calls.thread.set_topic(threadId, hash), hash ? [{ hash, bytes: text.encode(value) }] : [])
      if (hash) env.onPostContent?.(hash, text.encode(value))
    })

  const runThreadSetMinPosts = (threadId: string, value: number) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction('set_min_posts', env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for set_min_posts')
      await submit(env, role, Calls.thread.set_min_posts(threadId, value))
    })

  const runThreadSetAllowArt = (threadId: string, value: boolean) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction('set_allow_art', env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for set_allow_art')
      await submit(env, role, Calls.thread.set_allow_art(threadId, value))
    })

  const runThreadSetAllowAi = (threadId: string, value: boolean) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction('set_allow_ai', env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for set_allow_ai')
      await submit(env, role, Calls.thread.set_allow_ai(threadId, value))
    })

  const runThreadSetAllowAgi = (threadId: string, value: boolean) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAction('set_allow_agi', env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for set_allow_agi')
      await submit(env, role, Calls.thread.set_allow_agi(threadId, value))
    })

  const runBoardSetDescription = (value: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBoardSoft(env.roles)
      if (!signable(role)) throw new Error('no role for board settings')
      const hash = value ? toHex(hashOf(value)) : null
      await submit(env, role, Calls.board.set_description(env.boardId, hash), hash ? [{ hash, bytes: text.encode(value) }] : [])
      if (hash) env.onPostContent?.(hash, text.encode(value))
    })

  const boardSetting = (call: (env: ModEnv) => Call, role: RoleOption | null) =>
    runAction(async () => {
      const env = getEnv()
      if (!signable(role)) throw new Error('no role for board settings')
      await submit(env, role, call(env))
    })

  const runBoardSetMaxMedia = (value: number) =>
    boardSetting((env) => Calls.board.set_max_media(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runBoardSetBumpLimit = (value: number) =>
    boardSetting((env) => Calls.board.set_bump_limit(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runBoardSetPostRateLimit = (value: number) =>
    boardSetting((env) => Calls.board.set_post_rate_limit(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runBoardSetReactionRateLimit = (value: number) =>
    boardSetting((env) => Calls.board.set_reaction_rate_limit(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runBoardSetPowBits = (value: number) =>
    boardSetting((env) => Calls.board.set_pow_bits(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runBoardSetIgnoreForumBans = (value: boolean) =>
    boardSetting((env) => Calls.board.set_ignore_forum_bans(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runBoardSetReactions = (values: Uint8Array[]) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBoardSoft(env.roles)
      if (!signable(role)) throw new Error('no role for board settings')
      const hashes = values.map(toHex)
      const api = await gateway.connect(env.relayUrl)
      const board = model.scopes[forumKey(env.forumId)]?.entities.boards[env.boardId]
      const existing = new Set(board?.reactions.map(toHex))
      const keys = hashes.map((hash) => resourceKey(env.relayUrl, hash))
      const uploads = keys.flatMap((key, index) => {
        const hash = hashes[index]
        if (existing.has(hash)) return []
        const bytes = model.resources.reactions[key]?.bytes
        return bytes ? [{ hash, bytes }] : []
      })
      await api.append(Calls.board.set_reactions(env.boardId, hashes), uploads, roleTweak(role))
      commit({ type: 'reactionUpload.release', value: keys })
    })

  const runBoardSetPinned = (pinned: number[]) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBoardSoft(env.roles)
      if (!signable(role)) throw new Error('no role for board settings')
      await submit(env, role, Calls.board.set_pinned(env.boardId, pinned))
    })

  const runBoardAddModerator = (boardId: string, target: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBoardCore(env.roles)
      if (!signable(role)) throw new Error('no role for board settings')
      await submit(env, role, Calls.board.add_moderator(boardId, target.replace(/^0x/, '')))
    })

  const runBoardDelModerator = (boardId: string, target: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForBoardCore(env.roles)
      if (!signable(role)) throw new Error('no role for board settings')
      await submit(env, role, Calls.board.remove_moderator(boardId, target.replace(/^0x/, '')))
    })

  const runBoardClose = (value: boolean) =>
    boardSetting((env) => Calls.board.set_readonly(env.boardId, value), roleForBoardCore(getEnv().roles))

  const runThreadSetAdmin = (threadId: string, target: string | null) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAdminMgmt(env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for thread admin')
      await submit(env, role, Calls.thread.set_admin(threadId, target && target.replace(/^0x/, '')))
    })

  const runThreadAddModerator = (threadId: string, target: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAdminMgmt(env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for thread moderators')
      await submit(env, role, Calls.thread.add_moderator(threadId, target.replace(/^0x/, '')))
    })

  const runThreadDelModerator = (threadId: string, target: string) =>
    runAction(async () => {
      const env = getEnv()
      const role = roleForThreadAdminMgmt(env.rolesForThread(threadId))
      if (!signable(role)) throw new Error('no role for thread moderators')
      await submit(env, role, Calls.thread.remove_moderator(threadId, target.replace(/^0x/, '')))
    })

  return {
    runPostDelete,
    runPostEdit,
    runPostBanMedia,
    runPostUnbanMedia,
    runThreadAction,
    runBoardSelection,
    runPostSelection,
    runThreadCloseDelete,
    runThreadEditTopic,
    runBanTxid,
    runUnban,
    runBatchPostDelete,
    runBatchPostRestore,
    runBatchBan,
    runBoardSetDescription,
    runBoardSetMaxMedia,
    runBoardSetBumpLimit,
    runBoardSetPostRateLimit,
    runBoardSetReactionRateLimit,
    runBoardSetPowBits,
    runBoardSetIgnoreForumBans,
    runBoardSetReactions,
    runBoardSetPinned,
    runBoardAddModerator,
    runBoardDelModerator,
    runBoardClose,
    runThreadSetAdmin,
    runThreadSetMinPosts,
    runThreadSetAllowArt,
    runThreadSetAllowAi,
    runThreadSetAllowAgi,
    runThreadAddModerator,
    runThreadDelModerator,
  }
}

export type ModActions = ReturnType<typeof createModActions>
