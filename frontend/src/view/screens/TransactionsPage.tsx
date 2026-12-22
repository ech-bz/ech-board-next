import { createEffect, createMemo, createSignal, For, Match, on, Show, Switch } from 'solid-js'
import { Portal } from 'solid-js/web'
import type { PostSelectionAction } from '../../controller/commands/moderation'
import { EntityId } from '../../controller/io/ech/protocol/entityId'
import { toHex } from '../../model/content/hex'
import { canBanAny, roleForBan, roleForPostAction, type BanScope } from '../../model/rules/permissions'
import { signable, type RoleKind } from '../../model/rules/roles'
import { toggleSelection, type Selection } from '../../model/rules/selection'
import { forumKey } from '../../model/selectors/forum'
import { findForum } from '../../model/selectors/navigation'
import { transactionFeedKey, transactionId, type PostSummary, type TransactionSummary, type TransactionTab } from '../../model/state/inspection'
import { useForumController, useForumModel } from '../bindings/forum'
import { BanModal } from '../components/BanModal'
import { Button } from '../components/Button'
import { JsonTree } from '../components/debug/JsonTree'
import { Field } from '../components/Field'
import { DropdownMenu, type MenuItem } from '../components/Menu/DropdownMenu'
import { PageHeader } from '../components/PageHeader'
import { PostBody } from '../components/Post'
import { observeLoadMore } from '../effects/loadMore'
import { useErrors } from '../errors'
import { useI18n } from '../i18n'
import { useNav } from '../nav'
import { AutoModerationModal, type AutoModerationRule } from '../postSelection/AutoModerationModal'
import { ProgressPill } from '../postSelection/ProgressPill'
import { useRoutes } from '../route'

const scrollClass = 'min-h-0 flex-1 overflow-y-auto overscroll-y-contain pb-[env(safe-area-inset-bottom,0px)]'
const contentClass = 'mx-auto w-full max-w-4xl px-3 sm:px-4'
const tabs = [{ id: 'all', label: 'tx.all' }, { id: 'posts', label: 'tx.posts' }] as const
const banScopes: BanScope[] = ['thread', 'board', 'forum']

type BanSelection = { ids: string[]; kind: 'ban' | 'deleteBan'; scopes: BanScope[]; roleKinds: RoleKind[] }
type AutoModerationRun = { rule: AutoModerationRule; seen: Set<string>; pending: Map<string, PostSummary> }

function TxPrefixIndicator(props: { txid: string }) {
  return (
    <Show when={props.txid.startsWith('0000')}>
      <span class="shrink-0 rounded-adj-sm bg-warn/15 px-1 py-0.5 font-mono text-xs text-warn" title="TXID: 0000…">0000</span>
    </Show>
  )
}

export function TransactionsPage(props: { forumId: string; tab: TransactionTab; txid?: string; host?: string }) {
  const { t, lang, showDeleted } = useI18n()
  const { errorMessage } = useErrors()
  const model = useForumModel()
  const controller = useForumController()
  const nav = useNav()
  const { routeToPath } = useRoutes()
  const [input, setInput] = createSignal('')
  const [invalid, setInvalid] = createSignal(false)
  const root = () => forumKey(findForum(model, props.forumId)?.forumId ?? props.forumId)
  const scope = () => model.scopes[root()]
  const tab = () => props.tab
  const feed = () => model.resources.transactionFeeds[transactionFeedKey(root(), tab())]
  const transactions = () => feed()?.entries.filter((entry): entry is TransactionSummary => 'function' in entry)
  const posts = createMemo(() => feed()?.entries.filter((entry): entry is PostSummary => {
    if (!('postId' in entry)) return false
    const post = scope()?.entities.posts[entry.postId]
    const thread = post && scope()?.entities.threads[post.threadId]
    return !!post?.locallyVisible && toHex(post.txid) === entry.txid
      && (showDeleted() || (!post.hidden && !thread?.deleted))
  }))
  const selectableIds = createMemo(() => {
    const entities = scope()?.entities
    if (tab() !== 'posts' || !entities) return []
    return (posts() ?? []).flatMap(({ postId }) => {
      const post = entities.posts[postId]
      const thread = post && entities.threads[post.threadId]
      return thread && !post.locallyHidden && roleForPostAction('delete', thread.roles) ? [postId] : []
    })
  })
  const selectable = createMemo(() => new Set(selectableIds()))
  const [selection, setSelection] = createSignal<Selection>({ ids: [], lastId: null })
  const [banSelection, setBanSelection] = createSignal<BanSelection>()
  const [autoModalOpen, setAutoModalOpen] = createSignal(false)
  const [autoRun, setAutoRun] = createSignal<AutoModerationRun>()
  const [autoBusy, setAutoBusy] = createSignal(false)
  const [autoProcessed, setAutoProcessed] = createSignal(0)
  const selected = createMemo(() => new Set(selection().ids))
  const clearSelection = () => setSelection({ ids: [], lastId: null })
  const selectPost = (id: string, shift: boolean) => {
    setSelection((current) => toggleSelection(selectableIds(), current, id, shift) ?? current)
  }
  createEffect(on([root, tab, () => props.txid], () => {
    clearSelection()
    setBanSelection(undefined)
    setAutoRun(undefined)
    setAutoModalOpen(false)
  }, { defer: true }))
  createEffect(on(selectable, (available) => {
    const { ids, lastId } = selection()
    const remaining = ids.filter((id) => available.has(id))
    if (remaining.length !== ids.length) setSelection({ ids: remaining, lastId: remaining.length ? lastId : null })
  }))
  const moderationBusy = () => model.operations.moderating || model.operations.selectionProgress !== null
  const autoRoleKinds = createMemo(() => {
    const entities = scope()?.entities
    if (!entities) return []
    return [...Object.values(entities.forums), ...Object.values(entities.boards), ...Object.values(entities.threads)]
      .flatMap(({ roles }) => roles.filter(signable).map((role) => role.kind))
  })
  const autoStartBlocked = () => {
    const page = feed()
    return !page || !!page.loading || page.paused || !!page.error || moderationBusy() || autoBusy()
  }
  const applyAutoModeration = (rule: AutoModerationRule) => {
    const current = autoRun()
    if (current) setAutoRun({ ...current, rule })
    else {
      if (autoStartBlocked()) return
      const seen = new Set((feed()?.entries ?? []).map(({ txid }) => txid))
      setAutoProcessed(0)
      setAutoRun({ rule, seen, pending: new Map() })
    }
    setAutoModalOpen(false)
  }
  const moderateSelection = async (ids: string[], action: PostSelectionAction) => {
    const forumId = root()
    const completed = await controller.moderation.runPostSelection(forumId, ids, action)
    if (completed && root() === forumId && tab() === 'posts') {
      const processed = new Set(ids)
      setSelection(({ ids, lastId }) => {
        const remaining = ids.filter((id) => !processed.has(id))
        return { ids: remaining, lastId: remaining.length ? lastId : null }
      })
    }
    return completed
  }
  const matchesAutoRule = (entry: PostSummary, rule: AutoModerationRule): boolean => {
    const entities = scope()?.entities
    const post = entities?.posts[entry.postId]
    const thread = post && entities?.threads[post.threadId]
    if (!post || !thread || post.hidden || thread.deleted || post.author === null || toHex(post.txid) !== entry.txid) return false
    if (!roleForPostAction('delete', thread.roles) || !roleForBan(rule.scope, thread.roles)) return false
    if (rule.zeroPrefix && !entry.txid.startsWith('0000')) return false
    if (!rule.words.length) return true
    const text = post.plain.toLowerCase()
    return rule.words.some((word) => text.includes(word))
  }
  createEffect(() => {
    const run = autoRun()
    const page = feed()
    if (!run || tab() !== 'posts' || props.txid || !page || page.loading || page.paused || page.error) return
    for (const entry of page.entries) {
      if (!('postId' in entry) || run.seen.has(entry.txid)) continue
      run.seen.add(entry.txid)
      if (matchesAutoRule(entry, run.rule)) run.pending.set(entry.txid, entry)
    }
    if (autoBusy() || moderationBusy()) return
    const { scope, durationMs, reason } = run.rule
    for (const [txid, entry] of run.pending) {
      run.pending.delete(txid)
      if (!matchesAutoRule(entry, run.rule)) continue
      setAutoBusy(true)
      void moderateSelection([entry.postId], { kind: 'deleteBan', scope, durationMs, reason }).then((completed) => {
        if (autoRun()?.seen !== run.seen) return
        if (completed) setAutoProcessed((count) => count + 1)
        else setAutoRun(undefined)
      }).finally(() => setAutoBusy(false))
      break
    }
  })
  const selectionMenu = (): MenuItem[] => {
    const entities = scope()?.entities
    if (tab() !== 'posts' || props.txid || !entities) return []
    const items: MenuItem[] = []
    const automatic = autoRun()
    if (canBanAny(autoRoleKinds())) items.push({ label: t(automatic ? 'tx.autoEdit' : 'tx.autoModeration'), onClick: () => setAutoModalOpen(true) })
    if (automatic) items.push({ label: t('tx.autoStop'), onClick: () => setAutoRun(undefined) })
    if (!selected().size) return items
    if (!moderationBusy()) {
      const targets = selection().ids.flatMap((id) => {
        const post = entities.posts[id]
        return post && selectable().has(id) ? [{ post, roles: entities.threads[post.threadId].roles }] : []
      })
      const deleted = targets.filter(({ post }) => post.hidden).map(({ post }) => post.id)
      const live = targets.filter(({ post }) => !post.hidden).map(({ post }) => post.id)
      if (deleted.length) items.push({
        label: t('select.restoreSelected', { n: deleted.length }),
        onClick: () => { void moderateSelection(deleted, { kind: 'restore' }) },
      })
      if (live.length) items.push({
        label: t('select.deleteSelected', { n: live.length }),
        danger: true,
        onClick: () => { void moderateSelection(live, { kind: 'delete' }) },
      })
      const bannable = targets.filter(({ post }) => post.author !== null)
      if (bannable.length) {
        const scopes = banScopes.filter((scope) => bannable.every(({ roles }) => roleForBan(scope, roles)))
        if (scopes.length) {
          const ids = bannable.map(({ post }) => post.id)
          const roleKinds = bannable[0].roles.map((role) => role.kind)
          items.push({
            label: t('select.banSelected', { n: ids.length }),
            danger: true,
            onClick: () => setBanSelection({ ids, scopes, roleKinds, kind: 'ban' }),
          }, {
            label: t('select.deleteBanSelected', { n: ids.length }),
            danger: true,
            onClick: () => setBanSelection({ ids, scopes, roleKinds, kind: 'deleteBan' }),
          })
        }
      }
    }
    items.push({ label: t('select.clear'), onClick: clearSelection })
    return items
  }
  const detail = () => {
    const value = model.resources.transactionDetails[root()]
    return value?.txid === props.txid ? value : null
  }
  const readyDetail = () => {
    const value = detail()
    return value?.status === 'ready' ? value : null
  }
  const detailError = () => {
    const value = detail()
    return value?.status === 'error' ? value.error : null
  }
  const route = (txid?: string) => ({ page: 'transactions' as const, forumId: props.forumId, tab: tab(), txid })
  let scroller!: HTMLDivElement
  let sentinel!: HTMLDivElement
  const selectTab = (next: TransactionTab) => {
    if (next === tab()) return
    nav.navigate({ ...route(), tab: next })
  }
  const openTx = (event: MouseEvent, txid: string) => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    nav.navigate(route(txid))
  }

  createEffect(() => {
    setInput(props.txid ?? '')
    setInvalid(false)
  })

  createEffect(on(tab, () => { scroller.scrollTop = 0 }, { defer: true }))

  createEffect(() => {
    if (props.txid || !feed()?.next || feed()?.loading || feed()?.error || feed()?.olderError) return
    if (tab() === 'posts' && !posts()?.length) return
    observeLoadMore(sentinel, controller.loadMoreTransactions, scroller)
  })

  return (
    <section class="flex h-dvh min-w-0 flex-col overflow-hidden">
      <PageHeader
        title={t('tx.title')}
        subtitle={props.host}
        onBack={nav.back}
        trailing={<DropdownMenu items={selectionMenu()} triggerVariant="glass" />}
      />
      <div class={`${contentClass} shrink-0 pb-2`}>
        <form class="flex gap-2" onSubmit={(event) => {
          event.preventDefault()
          const txid = transactionId(input())
          if (!txid) setInvalid(true)
          else if (txid === props.txid) void controller.loadTransaction()
          else nav.navigate(route(txid))
        }}>
          <Field
            grow="min-w-0"
            class="font-mono"
            aria-label="TXID"
            aria-invalid={invalid()}
            placeholder="TXID"
            value={input()}
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            required
            onInput={(event) => { setInput(event.currentTarget.value); setInvalid(false) }}
          />
          <Button type="submit">{t('tx.show')}</Button>
        </form>
        <Show when={invalid()}>
          <p class="mt-1 text-sm text-danger" role="alert">{t('tx.invalid')}</p>
        </Show>
        <Show when={props.txid} fallback={
          <>
            <div class="mt-3 flex gap-1 border-b border-separator" role="tablist" aria-label={t('tx.title')} onKeyDown={(event) => {
              const next = event.key === 'Home' ? 'all' : event.key === 'End' ? 'posts'
                : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? (tab() === 'all' ? 'posts' : 'all') : null
              if (!next) return
              event.preventDefault()
              selectTab(next)
              event.currentTarget.querySelector<HTMLButtonElement>(`#tx-tab-${next}`)?.focus()
            }}>
              <For each={tabs}>
                {(entry) => (
                  <button
                    type="button"
                    id={`tx-tab-${entry.id}`}
                    role="tab"
                    aria-controls="tx-feed"
                    aria-selected={tab() === entry.id}
                    tabIndex={tab() === entry.id ? 0 : -1}
                    class="-mb-px cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-3 py-2 text-sm font-medium text-secondary hover:text-fg aria-selected:border-accent aria-selected:text-fg"
                    onClick={() => selectTab(entry.id)}
                  >{t(entry.label)}</button>
                )}
              </For>
            </div>
            <Show when={feed()?.paused}>
              <p class="pt-2 text-sm text-secondary">{t('tx.refreshPaused')}</p>
            </Show>
            <Show when={autoRun()}>
              <p class="pt-2 text-sm text-secondary" role="status">{t('tx.autoRunning', { n: autoProcessed() })}</p>
            </Show>
          </>
        }>
          <Button size="sm" class="mt-2" onClick={() => nav.navigate(route())}>{t('history.title')}</Button>
        </Show>
      </div>
      <div ref={scroller} id="tx-feed" class={scrollClass} classList={{ hidden: !!props.txid }} role="tabpanel" aria-labelledby={`tx-tab-${tab()}`} tabIndex={0}>
        <div class={contentClass}>
          <Show when={tab() === 'all'} fallback={
            <ul class="m-0 list-none p-0">
              <For each={posts()}>
                {(entry) => (
                  <Show when={scope()?.entities.posts[entry.postId]}>
                    {(post) => {
                      const thread = () => scope()?.entities.threads[post().threadId]
                      const number = () => `/${post().board}/${post().number}`
                      return (
                        <li>
                          <PostBody
                            post={post()}
                            ctx={{ forumId: root(), relayUrl: scope()?.relayUrl ?? '', boardId: EntityId.board(post().board) }}
                            slug={post().board}
                            threadNum={post().threadNumber}
                            numberLabel={number()}
                            numberSuffix={<TxPrefixIndicator txid={entry.txid} />}
                            selection={selectable().has(entry.postId) ? {
                              checked: selected().has(entry.postId),
                              label: number(),
                              onToggle: (shift) => selectPost(entry.postId, shift),
                            } : undefined}
                            threadClosed={thread()?.closed ?? false}
                            threadBroom={thread()?.opAdmin ?? false}
                            topic={post().op ? thread()?.topic : undefined}
                            pinned={post().op && thread()?.isPinned}
                            boardPage
                          />
                        </li>
                      )
                    }}
                  </Show>
                )}
              </For>
            </ul>
          }>
            <ul class="m-0 list-none p-0">
              <For each={transactions()}>
                {(entry) => (
                  <li class="border-b border-separator">
                    <a
                      class="block rounded-adj-md px-2 py-2 text-fg no-underline hover:bg-hover"
                      href={routeToPath(route(entry.txid))}
                      onClick={(event) => openTx(event, entry.txid)}
                    >
                      <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span class="min-w-0 break-all font-medium">{entry.function}</span>
                        <Show when={entry.time === null ? null : new Date(entry.time)}>
                          {(date) => <time class="text-sm text-secondary" dateTime={date().toISOString()}>{date().toLocaleString(lang())}</time>}
                        </Show>
                      </div>
                      <div class="flex items-center gap-1.5">
                        <span class="min-w-0 truncate font-mono text-sm text-accent" title={entry.txid}>{entry.txid}</span>
                        <TxPrefixIndicator txid={entry.txid} />
                      </div>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={!feed() || feed()?.loading === 'older' || (feed()?.loading === 'latest' && !feed()?.entries.length)}>
            <p class="py-2 text-secondary" role="status">{t('common.loading')}</p>
          </Show>
          <Show when={feed()?.error ?? feed()?.olderError}>
            {(message) => (
              <div class="flex flex-wrap items-center gap-2 py-2">
                <p class="min-w-0 break-words text-danger" role="alert">{errorMessage(message())}</p>
                <Button size="sm" disabled={!!feed()?.loading} onClick={() => void (feed()?.error ? controller.refreshTransactions() : controller.loadMoreTransactions())}>{t('forum.retry')}</Button>
              </div>
            )}
          </Show>
          <Show when={feed() && !feed()?.loading && !feed()?.error && !feed()?.olderError && !feed()?.next && !(tab() === 'posts' ? posts()?.length : transactions()?.length)}>
            <p class="py-2 text-secondary">{t(tab() === 'posts' ? 'tx.postsEmpty' : 'tx.empty')}</p>
          </Show>
          <Show when={tab() === 'posts' && feed()?.next && !feed()?.loading && !feed()?.error && !feed()?.olderError && !posts()?.length}>
            <Button class="my-2" size="sm" onClick={() => void controller.loadMoreTransactions()}>{t('tx.morePosts')}</Button>
          </Show>
          <div ref={sentinel} class="h-px" aria-hidden="true" />
        </div>
      </div>
      <Show when={props.txid}>
        <div class={scrollClass}>
          <div class={`${contentClass} pb-3 font-mono text-sm`}>
            <Switch fallback={<p class="text-secondary" role="status">{t('common.loading')}</p>}>
              <Match when={readyDetail()}>
                {(value) => <JsonTree data={value().data} />}
              </Match>
              <Match when={detailError()}>
                {(message) => <p class="break-words text-danger" role="alert">{errorMessage(message())}</p>}
              </Match>
              <Match when={detail()?.status === 'missing'}>
                <p class="text-danger" role="alert">{t('tx.notFound')}</p>
              </Match>
            </Switch>
          </div>
        </div>
      </Show>
      <Show when={tab() === 'posts' && model.operations.selectionProgress}>
        {(progress) => <ProgressPill label={t('select.progress', { done: progress().done, total: progress().total })} />}
      </Show>
      <Show when={banSelection()} keyed>
        {(request) => (
          <Portal>
            <BanModal
              roleKinds={request.roleKinds}
              scopes={request.scopes}
              txid={null}
              busy={moderationBusy()}
              onClose={() => setBanSelection(undefined)}
              onBan={async (scope, durationMs, reason) => {
                const completed = await moderateSelection(request.ids, { kind: request.kind, scope, durationMs, reason })
                if (completed && banSelection() === request) setBanSelection(undefined)
              }}
            />
          </Portal>
        )}
      </Show>
      <Show when={autoModalOpen()}>
        <Portal>
          <AutoModerationModal
            roleKinds={autoRoleKinds()}
            busy={!autoRun() && autoStartBlocked()}
            rule={autoRun()?.rule}
            onClose={() => setAutoModalOpen(false)}
            onApply={applyAutoModeration}
          />
        </Portal>
      </Show>
    </section>
  )
}
