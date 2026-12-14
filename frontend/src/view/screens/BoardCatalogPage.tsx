import { cva } from 'class-variance-authority'
import { createEffect, createSignal, Show } from 'solid-js'
import { contentUrl } from '../../model/content/content'
import type { MediaInfo } from '../../model/entities/media'
import { useBoardInfo, useForumController, useForumQueries, useLoadingMore, usePostSource, useThreadModel } from '../bindings/forum'
import { Button } from '../components/Button'
import { useIsMobile } from '../components/Gallery/useIsMobile'
import { IncrementalList } from '../components/IncrementalList'
import { PageHeader } from '../components/PageHeader'
import { PostStatus } from '../components/PostStatus'
import { RetryImage } from '../components/RetryImage'
import { TabBar } from '../components/TabBar'
import { observeLoadMore } from '../effects/loadMore'
import { useI18n } from '../i18n'
import { MusicIcon } from '../icons/MusicIcon'
import { useMobileTabs } from '../interactions/mobileNav'
import { useNav } from '../nav'
import { useRoutes } from '../route'

const bodyVariants = cva('p-2.5 sm:p-4 max-[899px]:pb-[calc(var(--mobile-tab)+16px)]')
const gridVariants = cva('grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] sm:gap-3')
const cardVariants = cva('min-w-0 overflow-hidden rounded-adj-md border border-separator bg-panel2 text-fg no-underline hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2')
const imageVariants = cva('aspect-[4/3] w-full bg-bg object-contain')
const audioVariants = cva('relative grid aspect-[4/3] w-full place-items-center bg-bg text-secondary')
const titleVariants = cva('line-clamp-2 text-lg font-semibold leading-tight [overflow-wrap:anywhere]')
const textVariants = cva('line-clamp-4 whitespace-pre-line text-md leading-snug [overflow-wrap:anywhere]')

export function BoardCatalogPage(props: { forumId: string; slug: string; heading: string }) {
  const { t } = useI18n()
  const read = useForumQueries()
  const store = useForumController()
  const board = useBoardInfo()
  const loadingMore = useLoadingMore()
  const nav = useNav()
  const mobile = useIsMobile()
  const tabs = useMobileTabs()
  const openThread = (number: number) => nav.navigate({ page: 'thread', forumId: props.forumId, slug: props.slug, threadNum: number })
  let sentinel!: HTMLDivElement
  createEffect(() => {
    if (board()?.next == null) return
    observeLoadMore(sentinel, store.loadMoreThreads)
  })

  return (
    <section data-board-catalog="" class="min-h-dvh min-w-0">
      <PageHeader title={t('board.catalog.title')} subtitle={props.heading || `/${props.slug}/`} onBack={nav.back} />
      <div class={bodyVariants()}>
        <Show when={read.catalogRowIds().length > 0} fallback={<p class="py-4 text-center text-secondary">{t('board.catalog.empty')}</p>}>
          <div class={gridVariants()}>
            <IncrementalList each={read.catalogRowIds()} revision={0} key={(id) => id}>
              {(id) => <CatalogThread id={id()} forumId={props.forumId} slug={props.slug} onOpen={openThread} />}
            </IncrementalList>
          </div>
        </Show>
        <Show when={board()?.next || loadingMore()}>
          <div class="flex justify-center pt-3">
            <Button size="sm" disabled={loadingMore()} onClick={() => { void store.loadMoreThreads() }}>
              {loadingMore() ? t('common.loading') : t('board.catalog.more')}
            </Button>
          </div>
        </Show>
        <div ref={sentinel} class="h-px" aria-hidden="true" />
      </div>
      <Show when={mobile()}>
        <TabBar boardsActive settingsActive={false} onGoHome={tabs.goHome} onOpenSettings={tabs.openSettings} />
      </Show>
    </section>
  )
}

function CatalogThread(props: { id: string; forumId: string; slug: string; onOpen: (number: number) => void }) {
  const { t, postTextLocale } = useI18n()
  const { threadPath } = useRoutes()
  const read = useForumQueries()
  const thread = useThreadModel(props.id)
  const op = usePostSource(() => thread()?.opId ?? '')
  const hidden = () => op()?.locallyHidden
  const hiddenStatus = () => {
    const reason = op()?.hideRuleName
    return reason ? `${t('post.hidden')} (${reason})` : t('post.hidden')
  }
  const cover = () => {
    if (hidden()) return undefined
    const items = op()?.media
    return items?.find((item) => item.banned || item.meta?.kind.type === 'image')
      ?? items?.find((item) => item.meta?.kind.type === 'video')
      ?? items?.find((item) => item.meta?.kind.type === 'audio')
  }
  const text = () => {
    const post = op()
    return post && !hidden() ? read.catalogText(post, postTextLocale().secret, `[${t('postForm.spoiler')}]`) : ''
  }

  return (
    <Show when={thread()}>
      {(thread) => (
        <a
          class={cardVariants()}
          href={threadPath(props.forumId, props.slug, thread().number)}
          onClick={(event) => {
            if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            event.preventDefault()
            props.onOpen(thread().number)
          }}
        >
          <Show when={cover()}>
            {(media) => <CatalogCover media={media()} />}
          </Show>
          <div class="flex flex-col gap-1 px-2.5 py-2">
            <div class="flex flex-wrap items-center justify-center gap-1.5 text-center text-sm text-secondary">
              <span>{t('thread.posts', { n: thread().postCount - thread().deletedCount })}</span>
              <Show when={!hidden()}>
                <PostStatus
                  deleted={(thread().deleted || op()?.deleted) && t('post.deleted')}
                  broom={thread().opAdmin}
                  closed={thread().closed}
                  pinned={thread().isPinned}
                />
              </Show>
            </div>
            <Show when={hidden()}>
              <span class="text-md text-secondary [overflow-wrap:anywhere]">{hiddenStatus()}</span>
            </Show>
            <Show when={!hidden() && thread().topic}>
              {(title) => <h3 class={titleVariants()}>{title()}</h3>}
            </Show>
            <Show when={text()}>
              {(body) => <p class={textVariants()}>{body()}</p>}
            </Show>
          </div>
        </a>
      )}
    </Show>
  )
}

function CatalogCover(props: { media: MediaInfo }) {
  const [failedAudio, setFailedAudio] = createSignal<string>()
  const audio = () => !props.media.banned && props.media.meta?.kind.type === 'audio'
  const image = () => props.media.banned ? '/static/banned_media.png' : props.media.thumbUrl
  return (
    <Show when={audio()} fallback={
      <Show when={image()} keyed>
        {(url) => <img class={imageVariants()} src={url} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true }} />}
      </Show>
    }>
      <div class={audioVariants()} aria-hidden="true">
        <MusicIcon width={40} height={40} />
        <Show when={image() !== failedAudio() && image()} keyed>
          {(url) => (
            <RetryImage
              class="absolute inset-0 size-full bg-bg object-contain"
              src={(relay) => contentUrl(relay, props.media.path, props.media.hash, 'thumbnail')}
              relay={props.media.relay}
              loadingPlaceholder={null}
              stopOnNotFound
              alt=""
              loading="lazy"
              decoding="async"
              onFinalError={() => setFailedAudio(url)}
            />
          )}
        </Show>
      </div>
    </Show>
  )
}
