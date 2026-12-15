import { cva } from 'class-variance-authority'
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { visibleBoardThread } from '../../model/selectors/collections'
import { forumKey } from '../../model/selectors/forum'
import { useForumController, useForumModel, useLoadingMore } from '../bindings/forum'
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
  const rows = () => {
    const current = scope()
    const ids = current?.boardViews[props.slug]?.threadIds ?? []
    return !current || showDeleted() ? ids : ids.filter((id) => visibleBoardThread(current, id))
  }
  const ctx = () => ({ relayUrl: scope()?.relayUrl ?? '', forumId: props.forumId, boardId: info()?.id ?? '' })
  const heading = () => {
    const description = info()?.description
    return description ? `/${props.slug}/ - ${description}` : `/${props.slug}/`
  }
  const loadingMore = useLoadingMore()
  const ea = useEntityActions()
  const store = useForumController()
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
    </section>
  )
}
