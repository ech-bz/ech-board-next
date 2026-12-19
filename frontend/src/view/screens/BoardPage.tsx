import { cva } from 'class-variance-authority'
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import type { BoardSelectionAction } from '../../controller/commands/moderation'
import { roleForBan, roleForThreadAction } from '../../model/rules/permissions'
import { toggleSelection, type Selection } from '../../model/rules/selection'
import { visibleBoardThread } from '../../model/selectors/collections'
import { forumKey } from '../../model/selectors/forum'
import { useForumController, useForumModel, useLoadingMore } from '../bindings/forum'
import { BanModal } from '../components/BanModal'
import { useIsMobile } from '../components/Gallery/useIsMobile'
import { IconButton } from '../components/IconButton'
import { DropdownMenu, type MenuItem } from '../components/Menu/DropdownMenu'
import { PageHeader } from '../components/PageHeader'
import { Snowfall } from '../components/Snowfall'
import { TabBar } from '../components/TabBar'
import { ThreadNavDown, ThreadNavUp } from '../components/ThreadNav'
import { ThreadPreview } from '../components/ThreadPreview'
import { observeLoadMore } from '../effects/loadMore'
import { useEntityActions } from '../entityActions'
import { useI18n } from '../i18n'
import { RotateCwIcon } from '../icons/RotateCwIcon'
import { SquarePenIcon } from '../icons/SquarePenIcon'
import { useMobileTabs } from '../interactions/mobileNav'
import { createPullToRefresh } from '../interactions/pullToRefresh'
import { useNav } from '../nav'
import { ProgressPill } from '../postSelection/ProgressPill'
import { useRoutes, type Route } from '../route'

const screenVariants = cva('board-viewport relative flex h-dvh min-w-0 flex-col')
const scrollVariants = cva('min-h-0 flex-1 overflow-y-auto overscroll-y-none [scrollbar-gutter:stable]')
const headerIconBtnVariants = cva('px-1 py-2 hover:bg-hover')
const boardMenuTriggerVariants = cva('px-1 py-2 hover:bg-hover')
const listVariants = cva('pl-[var(--board-list-padding-left)] pr-[var(--board-list-padding-right)]', {
  variants: {
    mobile: {
      false: 'pb-12 pt-4 [--board-list-padding-left:1.5rem] [--board-list-padding-right:1.5rem]',
      true: 'pb-[calc(var(--mobile-tab)+80px)] pt-2.5 [--board-list-padding-left:calc(1rem+env(safe-area-inset-left,0px))] [--board-list-padding-right:calc(1.25rem+env(safe-area-inset-right,0px))]',
    },
  },
})
const sentinelVariants = cva('h-px')
const moreVariants = cva('py-3 text-center text-md text-secondary')
const downSlotVariants = cva('absolute inset-x-0', {
  variants: { mobile: { true: 'bottom-[calc(var(--mobile-tab)+max(16px,env(safe-area-inset-bottom,0px)))]', false: 'bottom-3' } },
})

type BanSelection = { boardId: string; threadIds: string[]; kind: 'ban' | 'deleteBan' }

export function BoardPage(props: { forumId: string; slug: string; active: boolean; restoring: boolean; host?: string }) {
  const { t, showDeleted } = useI18n()
  const mobile = useIsMobile()
  const tabs = useMobileTabs()
  const model = useForumModel()
  const scope = () => model.scopes[forumKey(props.forumId)]
  const info = () => {
    const current = scope()
    return current?.entities.boards[current.boardIds[props.slug]]
  }
  const feed = () => scope()?.boardViews[props.slug]
  const rows = createMemo(() => {
    const current = scope()
    const ids = current?.boardViews[props.slug]?.threadIds ?? []
    return !current || showDeleted() ? ids : ids.filter((id) => visibleBoardThread(current, id))
  })
  const selectableIds = createMemo(() => {
    const current = scope()
    if (!props.active || !current) return []
    return rows().filter((id) => {
      const thread = current.entities.threads[id]
      return thread && !thread.locallyHidden && roleForThreadAction('delete', thread.roles) !== null
    })
  })
  const selectable = createMemo(() => new Set(selectableIds()))
  const [selection, setSelection] = createSignal<Selection>({ ids: [], lastId: null })
  const [banSelection, setBanSelection] = createSignal<BanSelection>()
  const selected = createMemo(() => new Set(selection().ids))
  const clearSelection = () => setSelection({ ids: [], lastId: null })
  const selectThread = (id: string, shift: boolean) => {
    const next = toggleSelection(selectableIds(), selection(), id, shift)
    if (next) setSelection(next)
  }
  createEffect(on(selectable, (available) => {
    const { ids, lastId } = selection()
    if (!props.active) {
      if (lastId !== null) clearSelection()
      setBanSelection(undefined)
      return
    }
    const remaining = ids.filter((id) => available.has(id))
    if (remaining.length !== ids.length) {
      setSelection({ ids: remaining, lastId: remaining.length ? lastId : null })
    }
  }))
  const ctx = () => ({ relayUrl: scope()?.relayUrl ?? '', forumId: props.forumId, boardId: info()?.id ?? '' })
  const heading = () => {
    const description = info()?.description
    return description ? `/${props.slug}/ - ${description}` : `/${props.slug}/`
  }
  const loadingMore = useLoadingMore()
  const ea = useEntityActions()
  const store = useForumController()
  const moderationBusy = () => model.operations.moderating || model.operations.selectionProgress !== null
  const moderateSelection = async (boardId: string, ids: string[], action: BoardSelectionAction) => {
    const completed = await store.moderation.runBoardSelection(props.forumId, boardId, ids, action)
    if (completed && props.active) {
      const processed = new Set(ids)
      setSelection((current) => {
        const remaining = current.ids.filter((id) => !processed.has(id))
        return { ids: remaining, lastId: remaining.length ? current.lastId : null }
      })
    }
    return completed
  }
  const nav = useNav()
  const { routeToPath } = useRoutes()
  const compose = () => nav.navigate({ page: 'compose', forumId: props.forumId, slug: props.slug })
  const openThread = (number: number) => nav.navigate({ page: 'thread', forumId: props.forumId, slug: props.slug, threadNum: number })
  const [scroller, setScroller] = createSignal<HTMLDivElement>()
  const [canScrollUp, setCanScrollUp] = createSignal(false)
  const [canScrollDown, setCanScrollDown] = createSignal(false)
  let content!: HTMLDivElement
  const scrollUp = () => scroller()?.scrollTo(0, 0)
  const scrollDown = () => {
    const root = scroller()
    if (root) root.scrollTo(0, root.scrollHeight)
  }
  createEffect(() => {
    const root = scroller()
    if (!props.active || !root) return
    const update = () => {
      setCanScrollUp(root.scrollTop > 1)
      setCanScrollDown(root.scrollHeight - root.clientHeight - root.scrollTop > 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(root)
    observer.observe(content)
    root.addEventListener('scroll', update, { passive: true })
    update()
    onCleanup(() => {
      root.removeEventListener('scroll', update)
      observer.disconnect()
    })
  })
  const canLoad = () => props.active && model.navigation.route?.page === 'board' && model.page.mode === 'board'
    && model.page.forumId === props.forumId && model.page.boardId === info()?.id
    && !model.navigation.loading && !model.navigation.refreshing
  const pull = createPullToRefresh(scroller, canLoad, () => { void store.refreshPage() })
  createEffect(on(() => props.active, (active) => {
    if (active && !props.restoring) scrollUp()
  }, { defer: true }))
  let sentinel!: HTMLDivElement
  createEffect(() => {
    const root = scroller()
    if (!root || !canLoad() || feed()?.next == null) return
    observeLoadMore(sentinel, async () => { if (canLoad() && !pull.pulling()) await store.loadMoreThreads() }, root)
  })
  const boardMenu = () => {
    const items: MenuItem[] = []
    const board = info()
    if (!board) return items
    const catalog: Route = { page: 'catalog', forumId: props.forumId, slug: props.slug }
    items.push({ label: t('board.catalog.open'), href: routeToPath(catalog), onClick: () => nav.navigate(catalog) })
    items.push({ label: t('mod.debug'), onClick: () => ea.openLogs('board', { kind: 'board', id: board.id }) })
    items.push({ label: t('mod.bans'), onClick: () => ea.openBans(t('mod.bans'), 'board', board.id) })
    items.push({ label: t('mod.moderators'), onClick: () => ea.openBoardModerators() })
    items.push({ label: t('mod.manageBoard'), onClick: ea.openBoardSettings })
    if (!selected().size) return items
    const current = scope()
    if (current && !moderationBusy()) {
      const threads = selection().ids.flatMap((id) => {
        const thread = current.entities.threads[id]
        return thread && selectable().has(id) ? [thread] : []
      })
      const deletable = threads.filter((thread) => !thread.deleted).map((thread) => thread.id)
      const bannable = threads.filter((thread) => {
        const op = thread.opId ? current.entities.posts[thread.opId] : undefined
        return op && op.author !== null && roleForBan('thread', thread.roles)
      }).map((thread) => thread.id)
      if (deletable.length) {
        items.push({
          label: t('select.deleteSelected', { n: deletable.length }),
          danger: true,
          onClick: () => { void moderateSelection(board.id, deletable, { kind: 'delete' }) },
        })
      }
      if (bannable.length) {
        items.push({
          label: t('select.banSelected', { n: bannable.length }),
          danger: true,
          onClick: () => setBanSelection({ boardId: board.id, threadIds: bannable, kind: 'ban' }),
        })
        items.push({
          label: t('select.deleteBanSelected', { n: bannable.length }),
          danger: true,
          onClick: () => setBanSelection({ boardId: board.id, threadIds: bannable, kind: 'deleteBan' }),
        })
      }
    }
    items.push({ label: t('select.clear'), onClick: clearSelection })
    return items
  }
  return (
    <section class={screenVariants()} data-parked={props.active ? undefined : ''} inert={!props.active}>
      <Show when={props.active}><Snowfall /></Show>
      <div ref={setScroller} data-board-scroll="" class={scrollVariants()} role="region" aria-label={heading()} tabIndex={0}>
        <PageHeader
          title={heading()}
          subtitle={props.host ?? ''}
          onBack={mobile() ? () => nav.back() : undefined}
          below={<Show when={props.active && canScrollUp()}><ThreadNavUp onClick={scrollUp} /></Show>}
          trailing={
            <>
              <IconButton size="lg" variant="glass" class={headerIconBtnVariants()} onClick={compose}>
                <SquarePenIcon width={20} height={20} />
              </IconButton>
              <Show when={props.active}>
                <DropdownMenu items={boardMenu()} triggerVariant="glass" class={boardMenuTriggerVariants()} />
              </Show>
            </>
          }
        />
        <div ref={content} class="relative">
          <div
            class={listVariants({ mobile: mobile() })}
            classList={{ 'motion-safe:transition-[translate] motion-safe:duration-200 motion-safe:ease-out': !pull.pulling() }}
            style={{ translate: pull.distance() > 0 ? `0 ${pull.distance()}px` : undefined }}
          >
            <For each={rows()}>
              {(id) => (
                <ThreadPreview
                  id={id}
                  ctx={ctx()}
                  active={props.active}
                  slug={props.slug}
                  onOpen={openThread}
                  selectable={selectable().has(id)}
                  selected={selected().has(id)}
                  onSelect={(shift) => selectThread(id, shift)}
                />
              )}
            </For>
            <div ref={sentinel} class={sentinelVariants()} />
            <Show when={props.active && loadingMore()}>
              <div class={moreVariants()}>{t('common.loading')}</div>
            </Show>
          </div>
          <Show when={pull.distance() > 0}>
            <RotateCwIcon
              width={16}
              height={16}
              class="pointer-events-none absolute left-1/2 z-10 origin-center -translate-1/2 text-fg"
              style={{ top: `${pull.distance() / 2}px`, opacity: pull.progress(), rotate: `${pull.progress() * 360}deg` }}
              aria-hidden="true"
            />
          </Show>
        </div>
      </div>
      <Show when={props.active && canScrollDown()}>
        <div class={downSlotVariants({ mobile: mobile() })}>
          <ThreadNavDown unread={0} onClick={scrollDown} />
        </div>
      </Show>
      <Show when={mobile()}>
        <TabBar boardsActive settingsActive={false} onGoHome={tabs.goHome} onOpenSettings={tabs.openSettings} />
      </Show>
      <Show when={props.active && model.operations.selectionProgress}>
        {(progress) => <ProgressPill label={t('select.progress', { done: progress().done, total: progress().total })} />}
      </Show>
      <Show when={props.active && banSelection()} keyed>
        {(request) => (
          <Portal>
            <BanModal
              roleKinds={scope()?.entities.threads[request.threadIds[0]]?.roles.map((role) => role.kind) ?? []}
              txid={null}
              busy={moderationBusy()}
              onClose={() => setBanSelection(undefined)}
              onBan={async (scope, durationMs, reason) => {
                const completed = await moderateSelection(request.boardId, request.threadIds, { kind: request.kind, scope, durationMs, reason })
                if (completed && banSelection() === request) setBanSelection(undefined)
              }}
            />
          </Portal>
        )}
      </Show>
    </section>
  )
}
