import { cva } from 'class-variance-authority'
import { createEffect, createMemo, createSignal, mapArray, on, onCleanup, Show, type Accessor } from 'solid-js'
import { createStore } from 'solid-js/store'
import { canPostAction } from '../../model/rules/permissions'
import { useForumController, useForumModel, useForumQueries, usePage } from '../bindings/forum'
import { ThreadPostList, type ThreadPostListHandle } from '../components/ThreadPostList'
import type { MenuItem } from '../components/Menu/DropdownMenu'
import { PageHeader } from '../components/PageHeader'
import { Post } from '../components/Post'
import { PostComposer } from '../components/PostComposer/PostComposer'
import { Snowfall } from '../components/Snowfall'
import { ThreadNavDown, ThreadNavUp } from '../components/ThreadNav'
import { ThreadAudioBar } from '../components/ThreadAudioPlayer'
import { ThreadSearch } from '../components/ThreadSearch'
import { scrollToThreadMatch } from '../effects/scroll'
import { createThreadScroll } from '../effects/threadScroll'
import { createThreadPostMeasurer } from '../effects/threadMeasurements'
import { createThreadWindow } from '../effects/threadWindow'
import { createThreadUnread } from '../effects/unread'
import { useEntityActions } from '../entityActions'
import { useI18n } from '../i18n'
import { ThreadMediaSizes, type StripSize } from '../interactions/mediaStrip'
import type { Post as PostModel } from '../../model/entities/post'
import { createThreadSearch } from '../interactions/threadSearch'
import { useNav } from '../nav'
import { PostSelectionProvider, usePostSelection } from '../postSelection/PostSelectionProvider'
import { ThreadSelectionMenu } from '../postSelection/ThreadSelectionMenu'
import { useThreadHtml } from '../threadHtml'
import { threadModItems } from '../threadModItems'

const emptyPostIds: readonly string[] = []
const screenVariants = cva('thread-viewport grid min-w-0 grid-rows-[auto_minmax(0,1fr)]')
const menuTriggerVariants = cva('ml-auto px-1 py-2 hover:bg-hover')
const listVariants = cva('post-list-gutters relative min-h-full')
const markerVariants = cva('mb-3 w-full border-t-2 border-dashed border-accent', {
  variants: { first: { true: 'mt-3', false: 'mt-1' } },
})

type ThreadPageProps = { forumId: string; slug: string; threadId: string; threadNum: number; active: boolean; hash: string; restoring: boolean }

export function ThreadPage(props: ThreadPageProps) {
  const { t } = useI18n()
  const controller = useForumController()
  const model = useForumModel()
  const page = usePage()
  const ea = useEntityActions()
  const openHtml = useThreadHtml()
  const canSelect = createMemo<boolean>((previous) => {
    if (!props.active || model.page.forumId !== props.forumId || model.page.threadId !== props.threadId) return previous
    return canPostAction('delete', ea.roleKinds(), false)
  }, false)
  const threadMenu = () => {
    const current = page()
    if (!current) return []
    const items: MenuItem[] = [{ label: t('thread.downloadHtml'), onClick: () => openHtml(props.forumId, current) }]
    items.push({ label: t('mod.debug'), onClick: () => ea.openLogs('thread', { kind: 'thread', id: current.id }) })
    if (ea.canBanAny()) items.push({ label: t('mod.banTxid'), onClick: () => ea.openBanTxid(current.id) })
    items.push({ label: t('mod.bans'), onClick: () => ea.openBans(t('mod.bans'), 'thread', current.id) })
    items.push({ label: t('mod.moderators'), onClick: () => ea.openThreadModerators(current.id) })
    items.push(...threadModItems(t, ea, { threadId: current.id }))
    return items
  }
  return (
    <PostSelectionProvider canSelect={canSelect()}>
      <ThreadBody
        {...props}
        threadMenu={threadMenu}
        onEdit={controller.beginPostEdit}
      />
    </PostSelectionProvider>
  )
}

function ThreadBody(props: ThreadPageProps & {
  threadMenu: () => ReturnType<typeof threadModItems>
  onEdit: (id: string) => void
}) {
  const { t, showDeleted, postTextLocale } = useI18n()
  const model = useForumModel()
  const read = useForumQueries()
  const nav = useNav()
  const scope = () => model.scopes[props.forumId]
  const page = () => scope()?.entities.threads[props.threadId]
  const connected = () => props.active && model.page.forumId === props.forumId && model.page.threadId === props.threadId
  const postOf = (id: string) => read.get(id, props.forumId)
  const showAudio = () => {
    const audio = model.audio
    return props.active && !!audio && audio.forumId === props.forumId && audio.threadId === props.threadId
  }
  const list = () => scope()?.threadPosts[props.threadId]
  const posts = () => (showDeleted() ? list()?.readyIds : page()?.deleted ? undefined : list()?.visibleIds) ?? emptyPostIds
  const heading = () => page()?.title || `#${props.threadNum}`
  const sub = () => (page()?.title ? `/${props.slug}/ - ${t('ui.threadLabel', { n: props.threadNum })}` : `/${props.slug}/`)
  const ctx = () => ({ relayUrl: scope()?.relayUrl ?? '', forumId: props.forumId, boardId: scope()?.boardIds[props.slug] ?? '' })
  const back = () => nav.back()
  const [virtualList, setVirtualList] = createSignal<ThreadPostListHandle>()
  const scroller = () => virtualList()?.dom.viewport
  const [postColumn, setPostColumn] = createSignal<HTMLDivElement>()
  const [measureHost, setMeasureHost] = createSignal<HTMLDivElement>()
  const selection = usePostSelection()
  const [expanded, setExpanded] = createStore<Record<string, true | undefined>>({})
  const scroll = createThreadScroll(
    () => postWindow.count(), read.resyncSeq, () => props.hash, scroller, postColumn, () => props.active, () => props.restoring,
    (intent) => {
      if (intent.target === 'unread') {
        if (!postWindow.jumpToUnread(intent.id)) scroll.down()
        return
      }
      const { number, search } = intent
      const id = read.postId(props.slug, number, props.forumId)
      if (!id || search && scrollToThreadMatch(scroller(), number, postWindow.measureRow)) return
      postWindow.jumpTo(id)
      if (search) scrollToThreadMatch(scroller(), number, postWindow.measureRow)
    },
  )
  const unread = createThreadUnread(() => posts().length, read.resyncSeq, scroll.viewport,
    (readCount) => postWindow.lastReadPost(readCount, scroll.postBounds()), connected)
  const mediaSizes = new WeakMap<PostModel, StripSize>()
  const postWindow = createThreadWindow(
    posts,
    () => list()?.revision ?? 0,
    unread.markerIndex,
    virtualList,
    postColumn,
    measureHost,
    createThreadPostMeasurer({
      getPost: postOf, locale: postTextLocale, renderPost, mediaSizes,
      context: (post, locale) => read.postRefContext(props.forumId, post, locale),
      canUseTemplates: () => !search.open(),
    }),
    scroll.canAnchor,
    connected,
  )
  const marker = createMemo(() => postWindow.layout().markerId)
  const down = () => {
    const id = marker() ?? (unread.unreadCount() > 0 ? posts()[model.unread.readCount] : undefined)
    if (id) scroll.unread(id)
    else scroll.down()
  }
  const search = createThreadSearch((id) => {
    const post = postOf(id)
    if (post) scroll.post(post.number, true)
  }, scroller, (id) => !!expanded[id], connected)

  function renderPost(id: Accessor<string>) {
    return (
      <Post
        id={id()}
        ctx={ctx()}
        threadClosed={page()?.closed ?? false}
        threadBroom={page()?.opAdmin ?? false}
        active={props.active}
        slug={props.slug}
        threadNum={props.threadNum}
        onEdit={props.onEdit}
        searchText={search.textOf(id())}
        searchMatches={search.matchesOf(id())}
        activeMatch={search.match()?.postId === id() ? search.match() : undefined}
        expansion={{
          get expanded() { return !!expanded[id()] },
          toggle: () => setExpanded(id(), expanded[id()] ? undefined : true),
        }}
      />
    )
  }

  createEffect(mapArray(posts, id => {
    const layout = createMemo<readonly unknown[]>((previous) => {
      if (!connected()) return previous
      const current = postOf(id)
      if (current) return [current.sequence, current.refsRevision, current.relNum, current.role, current.name,
        current.locallyVisible, current.locallyHidden, current.parts, current.media, current.reactions, current.aiText, current.pollTitle,
        current.pollChoices, current.voteStatus, expanded[id]]
      return previous
    }, [], { equals: (a, b) => a.length === b.length && a.every((value, index) => Object.is(value, b[index])) })
    createEffect(on(layout, () => postWindow.invalidate(id), { defer: true }))
  }))
  const invalidateLayout = () => postWindow.invalidate()
  createEffect(on(() => [model.preferences.lang, model.preferences.expandFolds, model.preferences.postOutline,
    model.preferences.appearance, model.preferences.reactionSizeOffset, selection?.canSelect()], invalidateLayout, { defer: true }))
  document.fonts.addEventListener('loadingdone', invalidateLayout)
  const mediaBreakpoint = window.matchMedia('(min-width: 900px)')
  mediaBreakpoint.addEventListener('change', invalidateLayout)
  const appearanceLoaded = (event: Event) => {
    if (event.target instanceof HTMLLinkElement && event.target.hasAttribute('data-appearance')) invalidateLayout()
  }
  document.addEventListener('load', appearanceLoaded, true)
  onCleanup(() => {
    document.fonts.removeEventListener('loadingdone', invalidateLayout)
    mediaBreakpoint.removeEventListener('change', invalidateLayout)
    document.removeEventListener('load', appearanceLoaded, true)
  })

  return (
    <section class={screenVariants()} data-parked={props.active ? undefined : ''} inert={!props.active}>
      <Show when={props.active}><Snowfall /></Show>
      <PageHeader
        title={heading()}
        subtitle={sub()}
        onBack={back}
        trailing={
          <Show when={connected() && page()}>
            <ThreadSelectionMenu
              items={[{ label: t('thread.search'), onClick: search.show }, ...props.threadMenu()]}
              variant="glass"
              class={menuTriggerVariants()}
            />
          </Show>
        }
        details={search.open() || showAudio() ? (
          <>
            <Show when={showAudio()}><ThreadAudioBar /></Show>
            <Show when={search.open()}>
              <ThreadSearch
                query={search.query()}
                index={search.index()}
                count={search.count()}
                inputRef={search.setInput}
                onChange={search.change}
                onStep={search.step}
                onClose={() => search.close()}
              />
            </Show>
          </>
        ) : undefined}
        below={
          <Show when={!scroll.atTop()}>
            <ThreadNavUp onClick={scroll.up} />
          </Show>
        }
      />
      <ThreadMediaSizes.Provider value={mediaSizes}>
        <ThreadPostList
          active={connected()}
          observe={postWindow.observe}
          label={heading}
          ready={setVirtualList}
          column={(
            <div ref={setPostColumn} data-post-column="" class={listVariants()}>
              <div ref={setMeasureHost} inert aria-hidden="true" class="invisible pointer-events-none h-0 overflow-hidden [contain:strict]" />
              <div data-thread-posts="" />
              <div data-thread-overlays="" class="pointer-events-none absolute inset-0 overflow-clip" />
            </div>
          ) as HTMLElement}
        >
          {id => (
            <>
              <Show when={marker() === id}>
                <div class={markerVariants({ first: postWindow.layout().firstMarker })} />
              </Show>
              {renderPost(() => id)}
            </>
          )}
        </ThreadPostList>
      </ThreadMediaSizes.Provider>
      <PostComposer
        mode="reply"
        active={props.active}
        slug={props.slug}
        nav={
          <Show when={!scroll.atEnd()}>
            <ThreadNavDown unread={unread.unreadCount()} onClick={down} />
          </Show>
        }
      />
    </section>
  )
}
