import { cva } from 'class-variance-authority'
import { createEffect, For, Show } from 'solid-js'
import { useBoardInfo, useForumController, useLoadingMore, useThreadIds } from '../bindings/forum'
import { useIsMobile } from '../components/Gallery/useIsMobile'
import { IconButton } from '../components/IconButton'
import { DropdownMenu, type MenuItem } from '../components/Menu/DropdownMenu'
import { PageHeader } from '../components/PageHeader'
import { Snowfall } from '../components/Snowfall'
import { TabBar } from '../components/TabBar'
import { ThreadPreview } from '../components/ThreadPreview'
import { observeLoadMore } from '../effects/loadMore'
import { useEntityActions } from '../entityActions'
import { useI18n } from '../i18n'
import { SquarePenIcon } from '../icons/SquarePenIcon'
import { useMobileTabs } from '../interactions/mobileNav'
import { useNav } from '../nav'
import { useRoutes, type Route } from '../route'

const pageVariants = cva('flex min-h-screen min-w-0 flex-col')
const screenVariants = cva('flex min-h-dvh flex-col')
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

export function BoardPage(props: { forumId: string; slug: string; heading: string; host?: string }) {
  const { t, showDeleted } = useI18n()
  const mobile = useIsMobile()
  const tabs = useMobileTabs()
  const rows = useThreadIds(showDeleted)
  const info = useBoardInfo()
  const loadingMore = useLoadingMore()
  const ea = useEntityActions()
  const store = useForumController()
  const nav = useNav()
  const { routeToPath } = useRoutes()
  const compose = () => nav.navigate({ page: 'compose', forumId: props.forumId, slug: props.slug })
  const openThread = (number: number) => nav.navigate({ page: 'thread', forumId: props.forumId, slug: props.slug, threadNum: number })
  let sentinel!: HTMLDivElement
  createEffect(() => {
    const board = info()
    if (!board || board.next === null) return
    observeLoadMore(sentinel, store.loadMoreThreads)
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
    <section class={mobile() ? screenVariants() : pageVariants()}>
      <Snowfall />
      <PageHeader
        title={props.heading}
        subtitle={props.host ?? ''}
        onBack={mobile() ? () => nav.back() : undefined}
        trailing={
          <>
            <IconButton size="lg" variant="glass" class={headerIconBtnVariants()} onClick={compose}>
              <SquarePenIcon width={20} height={20} />
            </IconButton>
            <DropdownMenu items={boardMenu()} triggerVariant="glass" class={boardMenuTriggerVariants()} />
          </>
        }
      />
      <div class={listVariants({ mobile: mobile() })}>
        <For each={rows()}>
          {(id) => (
            <ThreadPreview
              id={id}
              forumId={props.forumId}
              slug={props.slug}
              onOpen={openThread}
            />
          )}
        </For>
        <div ref={sentinel} class={sentinelVariants()} />
        <Show when={loadingMore()}>
          <div class={moreVariants()}>{t('common.loading')}</div>
        </Show>
      </div>
      <Show when={mobile()}>
        <TabBar boardsActive settingsActive={false} onGoHome={tabs.goHome} onOpenSettings={tabs.openSettings} />
      </Show>
    </section>
  )
}
