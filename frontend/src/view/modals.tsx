import { createContext, Show, useContext, type JSX } from 'solid-js'
import { toHex } from '../model/content/hex'
import type { EntityObject } from '../model/entities/entity'
import type { Post } from '../model/entities/post'
import { identityKey as esidHex } from '../model/rules/identity'
import { canBoardCore, canBoardSettings, canThreadAdminMgmt, roleForForumSettings, roleForThreadAction, type BanScope } from '../model/rules/permissions'
import { withThreadRoles, type RoleKind, type RoleOption } from '../model/rules/roles'
import { useForumController, useForumModel, useForumQueries } from './bindings/forum'
import { BanModal } from './components/BanModal'
import { AuthorHistoryModal } from './components/AuthorHistoryModal'
import { GrantRoleModal } from './components/GrantRoleModal'
import { BansModal } from './components/BansModal'
import { BoardSettingsModal } from './components/BoardSettingsModal'
import { CreateBoardModal } from './components/CreateBoardModal'
import { ForumTitleModal } from './components/ForumTitleModal'
import { LogsModal, type LogsTab } from './components/LogsModal/LogsModal'
import { ModeratorsModal } from './components/ModeratorsModal'
import { ThreadSettingsModal } from './components/ThreadSettingsModal'
import { TransactionModal } from './components/TransactionModal'
import { UnbanModal } from './components/UnbanModal'
import { useMod } from './mod'

export interface ModalsApi {
  openThreadSettings: (threadId: string) => void
  openThreadModerators: (threadId: string) => void
  openBoardModerators: () => void
  openForumModerators: (forumId: string) => void
  openBoardSettings: () => void
  openBan: (posts: Post[], threadId: string, deletePosts?: boolean) => void
  openBanTxid: (threadId: string) => void
  openBans: (title: string, kind: 'forum' | 'board' | 'thread', id: string, relayUrl?: string) => void
  openTransaction: (txid: string, relayUrl?: string) => void
  openUnban: (postId: string, threadId: string) => void
  openGrantRole: (postId: string, threadId: string) => void
  openLogs: (tab: LogsTab, object?: EntityObject, relayUrl?: string) => void
}

const ModalsCtx = createContext<ModalsApi>()

export function ModalsProvider(props: { roles: RoleOption[]; relayUrl: string; children: JSX.Element }) {
  const read = useForumQueries()
  const mod = useMod()
  const model = useForumModel()
  const controller = useForumController()
  const threadSettings = () => model.dialogs.threadSettings
  const moderators = () => {
    const target = model.dialogs.moderators
    if (!target) return null
    if (target.kind === 'thread') return read.moderatorsOf(target.threadId!)
    return target.kind === 'forum' ? read.forumModeratorsOf(target.forumId ?? '') : read.info()?.moderators ?? null
  }
  const banTarget = () => model.dialogs.banTarget
  const bans = () => model.dialogs.bans
  const boardSettings = () => model.dialogs.boardSettings
  const logs = () => model.dialogs.logs
  const roleKinds = (): RoleKind[] => props.roles.map((role) => role.kind)
  const api: ModalsApi = {
    openThreadSettings: controller.openThreadSettings,
    openThreadModerators: (id) => controller.openModerators('thread', id),
    openBoardModerators: () => controller.openModerators('board'),
    openForumModerators: (forumId) => controller.openModerators('forum', undefined, forumId),
    openBoardSettings: controller.openBoardSettings,
    openBan: (posts, threadId, deletePosts) => controller.openBan(posts.map((post) => post.id), threadId, deletePosts, posts.length === 1 ? toHex(posts[0].txid) : null),
    openBanTxid: controller.openBanTxid,
    openBans: controller.openBans,
    openTransaction: controller.openTransaction,
    openUnban: controller.openUnban,
    openGrantRole: controller.openGrantRole,
    openLogs: controller.openLogs,
  }

  return (
    <ModalsCtx.Provider value={api}>
      {props.children}
      <Show when={model.dialogs.forumTitle} keyed>
        {(dialog) => (
          <ForumTitleModal
            initial={read.forumObjectOf(dialog.forumId)?.title ?? ''}
            busy={mod.busy()}
            allowed={!!roleForForumSettings(read.forumObjectOf(dialog.forumId)?.roles ?? [])}
            onSave={(title) => { void controller.setForumTitle(dialog.forumId, title) }}
            onClose={() => controller.closeDialog('forumTitle')}
          />
        )}
      </Show>
      <Show when={model.dialogs.createBoard} keyed>
        {(dialog) => (
          <CreateBoardModal
            busy={mod.busy()}
            allowed={!!roleForForumSettings(read.forumObjectOf(dialog.forumId)?.roles ?? [])}
            onCreate={(slug, description) => { void controller.createBoard(dialog.forumId, slug, description) }}
            onClose={() => controller.closeDialog('createBoard')}
          />
        )}
      </Show>
      <Show when={threadSettings() ? read.threadObject(threadSettings()!) : undefined}>
        {(thread) => {
          const roles = () => withThreadRoles(props.roles, read.rolesForThread(thread().id))
          return (
            <ThreadSettingsModal
              threadId={thread().id}
              topic={thread().topic}
              minPosts={thread().minPosts}
              allowArt={thread().allowArt}
              allowAi={thread().allowAi}
              closed={thread().closed}
              deleted={thread().deleted}
              pinned={thread().pinned}
              admin={thread().admin ? esidHex(thread().admin!) : null}
              moderators={thread().moderators.map(esidHex)}
              canEdit={!!roleForThreadAction('edit_topic', roles())}
              canPin={!!roleForThreadAction('pin', roles())}
              canAdmin={canThreadAdminMgmt(roles().map((role) => role.kind))}
              mod={{
                busy: mod.busy(),
                setTopic: (id, value) => mod.runThreadEditTopic(id, value),
                setMinPosts: (id, value) => mod.runThreadSetMinPosts(id, value),
                setAllowArt: (id, value) => mod.runThreadSetAllowArt(id, value),
                setAllowAi: (id, value) => mod.runThreadSetAllowAi(id, value),
                close: (id) => mod.runThreadAction('close', id),
                open: (id) => mod.runThreadAction('open', id),
                delete: (id) => mod.runThreadAction('delete', id),
                restore: (id) => mod.runThreadAction('restore', id),
                closeDelete: (id) => mod.runThreadCloseDelete(id),
                togglePin: async (id) => { await controller.toggleThreadPin(id) },
                addModerator: (id, target) => mod.runThreadAddModerator(id, target),
                removeModerator: (id, target) => mod.runThreadDelModerator(id, target),
                setAdmin: (id, target) => mod.runThreadSetAdmin(id, target),
              }}
              onClose={() => controller.closeDialog('threadSettings')}
            />
          )
        }}
      </Show>
      <Show when={moderators()}>
        {(value) => <ModeratorsModal moderators={value()} onClose={() => controller.closeDialog('moderators')} />}
      </Show>
      <Show when={banTarget()}>
        <BanModal
          roleKinds={roleKinds()}
          busy={mod.busy()}
          txid={banTarget()?.txid ?? null}
          onClose={() => controller.closeDialog('banTarget')}
          onBan={async (scope, durationMs, reason, txid) => {
            const target = banTarget()
            if (!target) return
            const posts = target.postIds.flatMap((id) => { const post = read.get(id); return post ? [post] : [] })
            if (txid === null) await mod.runBatchBan(posts, target.threadId, scope, durationMs, reason)
            else await mod.runBanTxid(txid, target.threadId, scope, durationMs, reason)
            if (target.deletePosts) {
              if (posts.length === 1) await mod.runPostDelete(posts[0], 'delete', target.threadId)
              else await mod.runBatchPostDelete(posts, target.threadId)
            }
            controller.closeDialog('banTarget')
          }}
        />
      </Show>
      <Show when={bans()}>
        {(value) => <BansModal title={value().title} relayUrl={value().relayUrl ?? props.relayUrl} kind={value().kind} id={value().id} onClose={() => controller.closeDialog('bans')} />}
      </Show>
      <Show when={logs()}>
        {(state) => (
          <LogsModal
            tab={state().tab}
            relayUrl={state().relayUrl ?? props.relayUrl}
            boardId={read.info()?.boardId}
            object={state().object}
            onClose={() => controller.closeDialog('logs')}
          />
        )}
      </Show>
      <Show when={model.dialogs.authorHistory !== null}>
        <AuthorHistoryModal esid={model.dialogs.authorHistory ?? ''} relayUrl={props.relayUrl} onClose={() => controller.closeDialog('authorHistory')} />
      </Show>
      <Show when={model.dialogs.transaction} keyed>
        {(dialog) => (
          <TransactionModal txid={dialog.txid} relayUrl={dialog.relayUrl ?? props.relayUrl} onClose={() => controller.closeDialog('transaction')} />
        )}
      </Show>
      <Show when={model.dialogs.unbanTarget} keyed>
        {(target) => <UnbanModal postId={target.postId} threadId={target.threadId} onClose={() => controller.closeDialog('unbanTarget')} />}
      </Show>
      <Show when={model.dialogs.grantTarget} keyed>
        {(target) => (
          <GrantRoleModal
            postId={target.postId}
            threadId={target.threadId}
            canThread={canThreadAdminMgmt(roleKinds())}
            canBoard={canBoardCore(roleKinds())}
            onClose={() => controller.closeDialog('grantTarget')}
          />
        )}
      </Show>
      <Show when={boardSettings() && read.boardObject() && read.info()}>
        <BoardSettingsModal
          onClose={() => controller.closeDialog('boardSettings')}
          board={read.boardObject()!}
          description={read.boardInfo()?.description ?? ''}
          moderators={read.moderatorsOf(read.threadId() ?? '').board_mods.map(esidHex)}
          relayUrl={read.info()!.relayUrl}
          boardId={read.info()!.boardId}
          canCore={canBoardCore(roleKinds())}
          canSoft={canBoardSettings(roleKinds())}
          mod={{
            busy: mod.busy(),
            runBoardSetDescription: (text) => mod.runBoardSetDescription(text),
            runBoardSetMaxMedia: (v) => mod.runBoardSetMaxMedia(v),
            runBoardSetBumpLimit: (v) => mod.runBoardSetBumpLimit(v),
            runBoardSetPostRateLimit: (v) => mod.runBoardSetPostRateLimit(v),
            runBoardSetReactionRateLimit: (v) => mod.runBoardSetReactionRateLimit(v),
            runBoardSetPowBits: (v) => mod.runBoardSetPowBits(v),
            runBoardSetIgnoreForumBans: (v) => mod.runBoardSetIgnoreForumBans(v),
            runBoardSetReactions: (vals) => mod.runBoardSetReactions(vals),
            runBoardSetPinned: (pinned) => mod.runBoardSetPinned(pinned),
            runBoardAddModerator: (addr) => mod.runBoardAddModerator(read.info()!.boardId, addr),
            runBoardDelModerator: (addr) => mod.runBoardDelModerator(read.info()!.boardId, addr),
          }}
        />
      </Show>
    </ModalsCtx.Provider>
  )
}

export function useModals(): ModalsApi {
  const value = useContext(ModalsCtx)
  if (!value) throw new Error('useModals outside provider')
  return value
}
