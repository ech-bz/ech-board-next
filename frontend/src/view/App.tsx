import { Router, Route as RouterRoute, useIsRouting, useLocation } from '@solidjs/router'
import { cva } from 'class-variance-authority'
import { createEffect, createMemo, createSignal, on, onCleanup, Show } from 'solid-js'
import type { ForumRuntime } from '../controller/createController'
import { forumKey } from '../model/selectors/forum'
import { findForum } from '../model/selectors/navigation'
import { ForumProvider, useForumController, useForumModel, useForumQueries } from './bindings/forum'
import { GalleryProvider } from './components/Gallery/GalleryProvider'
import { useIsMobile } from './components/Gallery/useIsMobile'
import { NavPanel, type Section } from './components/NavPanel'
import { PostTooltipProvider } from './components/preview/PostTooltipProvider'
import { RelayAccessOverlay } from './components/RelayAccessOverlay'
import { StateScreen } from './components/StateScreen'
import { StatusPill } from './components/StatusPill'
import { AudioPlayerProvider } from './components/ThreadAudioPlayer'
import { ComposerBridgeProvider } from './composerBridge'
import { createHeldPageHeight } from './effects/heldPageHeight'
import { EntityActionsProvider } from './entityActions'
import { errorMessage } from './errors'
import { I18nProvider, useI18n } from './i18n'
import { IconSprite } from './icons/IconSprite'
import { ModalsProvider } from './modals'
import { NavProvider, useNav } from './nav'
import { parseRoute, type Route } from './route'
import { BoardCatalogPage } from './screens/BoardCatalogPage'
import { BoardPage } from './screens/BoardPage'
import { BoardsScreen } from './screens/BoardsScreen'
import { ComposePage } from './screens/ComposePage'
import { SettingsPage } from './screens/SettingsPage'
import { ThreadPage } from './screens/ThreadPage'
import { TransactionsPage } from './screens/TransactionsPage'
import { TitleSync } from './TitleSync'

const rootVariants = cva('min-h-dvh')
const asideVariants = cva('max-[899px]:hidden fixed left-0 top-0 bottom-0 z-nav flex flex-col border-r border-separator bg-panel1', {
  variants: {
    collapsed: {
      true: 'collapsed w-nav-collapsed',
      false: 'w-nav',
    },
  },
})
const mainVariants = cva('min-h-dvh min-w-0', {
  variants: {
    offset: {
      nav: 'min-[900px]:ml-nav',
      collapsed: 'min-[900px]:ml-nav-collapsed',
    },
  },
  defaultVariants: { offset: 'nav' },
})
const placeholderVariants = cva('flex min-h-dvh items-center justify-center p-8 text-secondary')

function Shell() {
  const store = useForumController()
  const read = useForumQueries()
  const model = useForumModel()
  const location = useLocation()
  const routing = useIsRouting()
  const nav = useNav()
  const { t } = useI18n()
  const mobile = useIsMobile()
  const context = () => model.navigation.context
  const roles = read.roles
  const boards = read.boards
  const collapsed = () => model.navigation.collapsed
  const loading = () => model.navigation.loading
  const error = () => model.navigation.error
  const reconnecting = () => model.navigation.reconnecting
  const refreshing = () => model.navigation.refreshing
  const routerPath = () => location.pathname + location.hash
  // Keep the outgoing page scrollable until the router has written the history entry.
  const committedPath = createMemo<string>((previous) => routing() ? previous : routerPath(), routerPath())
  const [historyPath, setHistoryPath] = createSignal<string>()
  let restoredPath: string | undefined
  const retainedThreadKey = createMemo(() => {
    const thread = model.retainedThread
    return thread ? `${thread.forumId}/${thread.threadId}` : null
  })
  const matchesRetainedThread = (route: Route | null) => {
    const retained = model.retainedThread
    if (route?.page !== 'thread' || !retained || retained.slug !== route.slug || retained.number !== route.threadNum) return false
    const forum = findForum(model, route.forumId)
    return !!forum && retained.forumId === forumKey(forum.forumId)
  }
  const onHistory = () => {
    const target = window.location.pathname + window.location.hash
    const route = parseRoute(target, model.navigation.defaultForumId)
    const cached = route.page === 'board' ? model.scopes[forumKey(route.forumId)]?.boardViews[route.slug]
      : matchesRetainedThread(route)
    if (!cached) return
    // Reveal the cached list before the browser restores the history entry's scroll position.
    restoredPath = target
    setHistoryPath(target)
  }
  window.addEventListener('popstate', onHistory, true)
  onCleanup(() => window.removeEventListener('popstate', onHistory, true))
  createEffect(on(committedPath, () => setHistoryPath(undefined), { defer: true }))
  const path = createMemo(() => historyPath() ?? committedPath())
  const route = createMemo(() => parseRoute(path(), model.navigation.defaultForumId))

  createEffect(() => {
    if (!model.navigation.ready) return
    const current = route()
    const fromHistory = restoredPath === path()
    restoredPath = undefined
    void store.navigate(current, { restoreHistory: fromHistory }).then((redirect) => { if (redirect) nav.navigate(redirect) })
    if (current.page === 'boards' && path() !== '/' && model.navigation.defaultForumId !== null) nav.home()
  })
  createEffect(() => {
    for (const item of model.notifications) {
      store.dismissNotification(item.id)
      window.alert(errorMessage(item.message, model.preferences.lang))
    }
  })

  const threadRoute = createMemo(() => {
    const current = route()
    return current.page === 'thread' ? current : null
  })
  const cachedThread = () => matchesRetainedThread(threadRoute()) && (!error() || !matchesRetainedThread(model.navigation.route))
  const boardRoute = createMemo(() => {
    const current = route()
    return current.page === 'board' ? current : null
  })
  const activeBoard = createMemo(() => {
    const board = boardRoute()
    return board ? `${forumKey(board.forumId)}/${board.slug}` : null
  })
  const retainedBoardKey = createMemo<string | null>((previous) => {
    const key = activeBoard() ?? previous
    if (key === null) return null
    const [forumId, slug] = key.split('/')
    return model.scopes[forumId]?.boardViews[slug] ? key : null
  }, null)
  const cachedBoard = () => {
    const active = activeBoard()
    const failed = model.navigation.route
    if (error() && failed?.page === 'board' && active === `${forumKey(failed.forumId)}/${failed.slug}`) return false
    return active !== null && active === retainedBoardKey()
  }
  const catalogRoute = createMemo(() => {
    const current = route()
    return current.page === 'catalog' ? current : null
  })
  const composeRoute = createMemo(() => {
    const current = route()
    return current.page === 'compose' ? current : null
  })
  const transactionsRoute = createMemo(() => {
    const current = route()
    return current.page === 'transactions' ? current : null
  })
  const section = (): Section => (route().page === 'settings' ? 'settings' : 'boards')
  const setting = () => {
    const current = route()
    return current.page === 'settings' ? (current.setting ?? null) : null
  }
  const currentBoard = () => {
    const current = route()
    if ('slug' in current) {
      return boards().find((board) => board.slug === current.slug) ?? null
    }
    return null
  }
  const goSection = (next: Section) => nav.section(next)
  const forumHost = (forumId: string) => {
    const forum = model.navigation.forums.find((item) => forumKey(item.forumId) === forumKey(forumId))
    return forum ? new URL(forum.relayUrl).host : undefined
  }
  const boardHeading = () => {
    const board = currentBoard()
    if (!board) return ''
    return board.title ? `/${board.slug}/ - ${board.title}` : `/${board.slug}/`
  }

  const held = createHeldPageHeight(() => loading() || refreshing(), () => !!error())

  const panel = () => (
    <NavPanel
      collapsed={collapsed()}
      section={section()}
      setting={setting()}
      onToggleCollapsed={store.toggleSidebar}
      onOpenSetting={(slug) => nav.navigate({ page: 'settings', setting: slug })}
      settingsHref="/settings"
      onNavigateSection={goSection}
    />
  )

  return (
    <ModalsProvider roles={roles()} relayUrl={context()?.relayUrl ?? ''}>
        <EntityActionsProvider roles={roles()}>
          <ComposerBridgeProvider>
            <GalleryProvider>
              <PostTooltipProvider boardPage={boardRoute() != null}>
                <div class={rootVariants()}>
                  <IconSprite />
                  <TitleSync boards={boards()} />
                  <aside class={asideVariants({ collapsed: collapsed() })}>{panel()}</aside>
                  <main ref={held.ref} class={mainVariants({ offset: collapsed() ? 'collapsed' : 'nav' })} style={{ 'min-height': !cachedBoard() && !cachedThread() && (loading() || (refreshing() && !threadRoute())) ? `${held.height()}px` : '' }}>
                    <Show when={retainedBoardKey()} keyed>
                      {(key) => {
                        const [forumId, slug] = key.split('/')
                        return <BoardPage forumId={forumId} slug={slug} active={cachedBoard() && activeBoard() === key} host={forumHost(forumId)} />
                      }}
                    </Show>
                    <Show when={retainedThreadKey()} keyed>
                      {(_key) => {
                        const thread = model.retainedThread!
                        return (
                          <ThreadPage
                            forumId={thread.forumId}
                            slug={thread.slug}
                            threadId={thread.threadId}
                            threadNum={thread.number}
                            active={cachedThread()}
                            hash={path().match(/#.*$/)?.[0] ?? ''}
                            restoring={historyPath() !== undefined}
                          />
                        )
                      }}
                    </Show>
                    <Show when={!cachedBoard() && !cachedThread()}>
                      <Show when={!loading() && !error()} fallback={<StateScreen error={error()} />}>
                        <Show when={catalogRoute()}>
                          {(r) => <BoardCatalogPage forumId={r().forumId} slug={r().slug} heading={boardHeading()} />}
                        </Show>
                        <Show when={composeRoute()}>
                          {(r) => <ComposePage forumId={r().forumId ?? ''} slug={r().slug} heading={boardHeading()} />}
                        </Show>
                        <Show when={transactionsRoute()}>
                          {(r) => <TransactionsPage forumId={r().forumId} tab={r().tab} txid={r().txid} host={forumHost(context()?.forumId ?? r().forumId)} />}
                        </Show>
                        <Show when={route().page === 'boards' ? true : null}>
                          <Show when={!mobile()} fallback={<BoardsScreen />}>
                            <div class={placeholderVariants()}>{t('ui.boardSelectText')}</div>
                          </Show>
                        </Show>
                        <Show when={route().page === 'settings' ? true : null}>
                          <SettingsPage setting={setting()} baseHref="/settings" />
                        </Show>
                      </Show>
                    </Show>
                  </main>
                  <StatusPill reconnecting={reconnecting()} refreshing={refreshing()} />
                </div>
              </PostTooltipProvider>
            </GalleryProvider>
          </ComposerBridgeProvider>
        </EntityActionsProvider>
      </ModalsProvider>
  )
}

export default function App(props: { runtime: ForumRuntime }) {
  return (
    <ForumProvider runtime={props.runtime}>
      <Router>
        <RouterRoute path="*" component={() => (
          <NavProvider>
            <I18nProvider>
              <AudioPlayerProvider>
                <Shell />
                <RelayAccessOverlay />
              </AudioPlayerProvider>
            </I18nProvider>
          </NavProvider>
        )}
        />
      </Router>
    </ForumProvider>
  )
}
