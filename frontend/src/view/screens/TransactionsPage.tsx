import { createEffect, createSignal, For, Match, on, Show, Switch } from 'solid-js'
import { EntityId } from '../../controller/io/ech/protocol/entityId'
import { toHex } from '../../model/content/hex'
import { forumKey } from '../../model/selectors/forum'
import { findForum } from '../../model/selectors/navigation'
import { transactionFeedKey, transactionId, type PostSummary, type TransactionSummary, type TransactionTab } from '../../model/state/inspection'
import { useForumController, useForumModel } from '../bindings/forum'
import { Button } from '../components/Button'
import { JsonTree } from '../components/debug/JsonTree'
import { Field } from '../components/Field'
import { PageHeader } from '../components/PageHeader'
import { PostBody } from '../components/Post'
import { observeLoadMore } from '../effects/loadMore'
import { useErrors } from '../errors'
import { useI18n } from '../i18n'
import { useNav } from '../nav'
import { useRoutes } from '../route'

const scrollClass = 'min-h-0 flex-1 overflow-y-auto overscroll-y-contain pb-[env(safe-area-inset-bottom,0px)]'
const contentClass = 'mx-auto w-full max-w-4xl px-3 sm:px-4'
const tabs = [{ id: 'all', label: 'tx.all' }, { id: 'posts', label: 'tx.posts' }] as const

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
  const posts = () => feed()?.entries.filter((entry): entry is PostSummary => {
    if (!('postId' in entry)) return false
    const post = scope()?.entities.posts[entry.postId]
    const thread = post && scope()?.entities.threads[post.threadId]
    return !!post?.locallyVisible && toHex(post.txid) === entry.txid
      && (showDeleted() || (!post.hidden && !thread?.deleted))
  })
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
      <PageHeader title={t('tx.title')} subtitle={props.host} onBack={nav.back} />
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
                      return (
                        <li>
                          <PostBody
                            post={post()}
                            ctx={{ forumId: root(), relayUrl: scope()?.relayUrl ?? '', boardId: EntityId.board(post().board) }}
                            slug={post().board}
                            threadNum={post().threadNumber}
                            numberLabel={`/${post().board}/${post().number}`}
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
                      <div class="truncate font-mono text-sm text-accent" title={entry.txid}>{entry.txid}</div>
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
    </section>
  )
}
