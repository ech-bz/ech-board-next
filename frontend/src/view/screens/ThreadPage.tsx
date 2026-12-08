import { useLocation } from '@solidjs/router'
import { cva } from 'class-variance-authority'
import { createMemo, createSignal, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { canPostAction } from '../../model/rules/permissions'
import { useForumController, useForumModel, useForumQueries, usePage } from '../bindings/forum'
import { IncrementalList } from '../components/IncrementalList'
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
import { createThreadWindow } from '../effects/threadWindow'
import { createThreadUnread } from '../effects/unread'
import { useEntityActions } from '../entityActions'
import { useI18n } from '../i18n'
import { createThreadSearch } from '../interactions/threadSearch'
import { useNav } from '../nav'
import { PostSelectionProvider } from '../postSelection/PostSelectionProvider'
import { ThreadSelectionMenu } from '../postSelection/ThreadSelectionMenu'
import { threadModItems } from '../threadModItems'

const screenVariants = cva('thread-viewport grid min-w-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)]')
const scrollVariants = cva('min-h-0 min-w-0 overflow-y-auto overscroll-y-contain focus:outline-hidden [overflow-anchor:none]')
const menuTriggerVariants = cva('ml-auto px-1 py-2 hover:bg-hover')
const listVariants = cva('relative min-h-full pl-[calc(1rem+env(safe-area-inset-left,0px))] pr-[calc(1rem+env(safe-area-inset-right,0px))] min-[900px]:pl-4 min-[900px]:pr-3.5')
const markerVariants = cva('mb-3 w-full border-t-2 border-dashed border-accent will-change-transform', {
  variants: { first: { true: 'mt-3', false: 'mt-1' } },
})

export function ThreadPage(props: { forumId: string; slug: string; threadNum: number }) {
  const { t } = useI18n()
  const controller = useForumController()
  const page = usePage()
  const ea = useEntityActions()
  const canSelect = createMemo(() => canPostAction('delete', ea.roleKinds(), false))
  const threadMenu = () => {
    const current = page()
    if (!current) return []
    const items: MenuItem[] = []
    items.push({ label: t('mod.debug'), onClick: () => ea.openLogs('thread', { kind: 'thread', id: current.id }) })
    items.push({ label: t('mod.bans'), onClick: () => ea.openBans(t('mod.bans'), 'thread', current.id) })
    if (ea.canBanAny()) items.push({ label: t('mod.banTxid'), onClick: () => ea.openBanTxid(current.id) })
    items.push({ label: t('mod.moderators'), onClick: () => ea.openThreadModerators(current.id) })
    items.push(...threadModItems(t, ea, { threadId: current.id }))
    return items
  }
  return (
    <PostSelectionProvider canSelect={canSelect()}>
      <ThreadBody
        forumId={props.forumId}
        slug={props.slug}
        threadNum={props.threadNum}
        threadMenu={threadMenu}
        onEdit={controller.beginPostEdit}
      />
    </PostSelectionProvider>
  )
}

function ThreadBody(props: {
  forumId: string
  slug: string
  threadNum: number
  threadMenu: () => ReturnType<typeof threadModItems>
  onEdit: (id: string) => void
}) {
  const { t, showDeleted } = useI18n()
  const model = useForumModel()
  const read = useForumQueries()
  const nav = useNav()
  const page = usePage()
  const showAudio = () => {
    const audio = model.audio
    return !!audio && audio.forumId === model.page.forumId && audio.threadId === page()?.id
  }
  const location = useLocation()
  const posts = () => read.postsOf(showDeleted())
  const list = read.threadPosts
  const heading = () => read.threadTitle() || `#${props.threadNum}`
  const sub = () => (read.threadTitle() ? `/${props.slug}/ - ${t('ui.threadLabel', { n: props.threadNum })}` : `/${props.slug}/`)
  const back = () => nav.back()
  const [scroller, setScroller] = createSignal<HTMLDivElement>()
  const [postColumn, setPostColumn] = createSignal<HTMLDivElement>()
  const [expanded, setExpanded] = createStore<Record<string, true | undefined>>({})
  const scroll = createThreadScroll(
    () => posts().length, read.resyncSeq, () => location.hash, scroller, postColumn,
    (number, search) => {
      const id = read.postId(props.slug, number, props.forumId)
      if (!id || search && scrollToThreadMatch(scroller(), number, postWindow.measureRow)) return
      postWindow.jumpTo(id)
      if (search) scrollToThreadMatch(scroller(), number, postWindow.measureRow)
    },
    () => postWindow.update(),
  )
  const unread = createThreadUnread(() => posts().length, read.resyncSeq, scroll.viewport, (readCount) => postWindow.lastReadPost(readCount))
  const postWindow = createThreadWindow(
    posts,
    () => list()?.revision ?? 0,
    unread.markerIndex,
    (id) => {
      const position = list()?.positions[id]
      return position ? (showDeleted() ? position.readyCount : position.visibleCount) - 1 : -1
    },
    scroller,
    postColumn,
    scroll.canAnchor,
  )
  const marker = createMemo(() => postWindow.layout().markerId)
  const search = createThreadSearch((id) => {
    const post = read.get(id)
    if (post) scroll.post(post.number, true)
  }, scroller, (id) => !!expanded[id])

  return (
    <section class={screenVariants()}>
      <Snowfall />
      <PageHeader
        title={heading()}
        subtitle={sub()}
        onBack={back}
        trailing={
          <Show when={page()}>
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
      <div ref={setScroller} data-thread-scroll="" class={scrollVariants()} tabIndex={0} role="region" aria-label={heading()}>
        <div ref={setPostColumn} data-post-column="" class={listVariants()}>
          <div aria-hidden="true" style={{ height: `${postWindow.layout().top}px` }} />
          <IncrementalList each={postWindow.layout().ids} revision={0} key={(id) => id}>
            {(id) => (
              <div class="flow-root" ref={(node) => postWindow.observe(id(), node)}>
                <Show when={marker() === id()}>
                  <div class={markerVariants({ first: postWindow.layout().firstMarker })} />
                </Show>
                <Post
                  id={id()}
                  forumId={props.forumId}
                  threadId={page()!.id}
                  threadClosed={page()!.closed}
                  threadBroom={page()!.opAdmin}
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
              </div>
            )}
          </IncrementalList>
          <div aria-hidden="true" style={{ height: `${postWindow.layout().bottom}px` }} />
          <div data-thread-overlays="" class="pointer-events-none absolute inset-0 overflow-clip" />
        </div>
      </div>
      <PostComposer
        mode="reply"
        slug={props.slug}
        nav={
          <Show when={!scroll.atEnd()}>
            <ThreadNavDown unread={unread.unreadCount()} onClick={scroll.down} />
          </Show>
        }
      />
    </section>
  )
}
