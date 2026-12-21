import { useLocation, useNavigate } from '@solidjs/router'
import { createContext, useContext, type JSX } from 'solid-js'
import { transactionId } from '../model/state/inspection'
import { useForumModel, useForumQueries } from './bindings/forum'
import { depthOf, parentRoute, parseRoute, useRoutes, type Route } from './route'
export type Section = 'boards' | 'settings'

export interface Nav {
  navigate: (route: Route) => void
  navigatePath: (path: string) => void
  openTransaction: (txid: string, relayUrl?: string) => void
  home: () => void
  back: () => void
  section: (section: Section) => void
}

const NavContext = createContext<Nav | null>(null)

export function NavProvider(props: { children: JSX.Element }) {
  const router = useNavigate()
  const model = useForumModel()
  const read = useForumQueries()
  const { routeToPath } = useRoutes()
  const location = useLocation()
  let canGoBack = false
  const current = () => parseRoute(location.pathname + location.hash, model.navigation.defaultForumId)
  const go = (route: Route) => {
    const from = current()
    const to = routeToPath(route)
    if (routeToPath(from) === to) return
    const fromSettings = from.page === 'settings'
    const toSettings = route.page === 'settings'
    const opensTransactions = route.page === 'transactions' && (from.page !== 'transactions' || route.tab !== from.tab)
    const replace = !opensTransactions && (fromSettings || (!toSettings && depthOf(route) <= depthOf(from)))
    if (!replace) canGoBack = true
    router(to, { replace })
  }
  const openTransaction = (raw: string, relayUrl?: string) => {
    const context = model.navigation.context
    const forumId = !relayUrl || context?.relayUrl === relayUrl ? context?.forumId
      : model.navigation.forums.find((forum) => forum.relayUrl === relayUrl || read.relayUrl(forum.forumId) === relayUrl)?.forumId
    const txid = transactionId(raw)
    if (forumId && txid) go({ page: 'transactions', forumId, tab: 'all', txid })
  }
  const navigatePath = (path: string) => go(parseRoute(path, model.navigation.defaultForumId))
  const home = () => router('/', { replace: true })
  const back = () => {
    if (canGoBack) {
      router(-1)
      return
    }
    const parent = parentRoute(current())
    if (parent) go(parent)
  }
  const section = (target: Section) => {
    const from = current()
    if (target === 'settings') {
      go({ page: 'settings' })
      return
    }
    if (from.page === 'settings') {
      if (canGoBack) {
        router(-1)
        return
      }
      go(model.navigation.lastContentRoute ?? { page: 'boards' })
      return
    }
    if (from.page === 'boards') return
    go({ page: 'boards' })
  }
  return <NavContext.Provider value={{ navigate: go, navigatePath, openTransaction, home, back, section }}>{props.children}</NavContext.Provider>
}

export function useNav(): Nav {
  const nav = useContext(NavContext)
  if (!nav) throw new Error('nav is missing')
  return nav
}
