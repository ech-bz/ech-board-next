import { cva } from 'class-variance-authority'
import { createEffect, createUniqueId, onCleanup, onMount, Show } from 'solid-js'
import { useBoardInfo, useForumController, useForumQueries, useLoadingMore, usePostSource, useThreadModel } from '../bindings/forum'
import { observeLoadMore } from '../effects/loadMore'
import { useI18n } from '../i18n'
import { useRoutes } from '../route'
import { Button } from './Button'
import { IncrementalList } from './IncrementalList'

const dialogVariants = cva('fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_1.5rem)] max-w-[72rem] overflow-hidden rounded-lg border border-separator bg-panel1 p-0 text-fg backdrop:bg-scrim open:flex open:flex-col')
const headerVariants = cva('flex flex-none items-center justify-between gap-3 border-b border-separator px-3 py-2.5 sm:px-4')
const bodyVariants = cva('min-h-0 overflow-y-auto overscroll-y-contain p-2.5 sm:p-4')
const gridVariants = cva('grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] sm:gap-3')
const cardVariants = cva('min-w-0 overflow-hidden rounded-md border border-separator bg-panel2 text-fg no-underline hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2')
const imageVariants = cva('aspect-[4/3] w-full bg-bg object-contain')
const titleVariants = cva('line-clamp-2 text-lg font-semibold leading-tight [overflow-wrap:anywhere]')
const textVariants = cva('line-clamp-4 whitespace-pre-line text-md leading-snug [overflow-wrap:anywhere]')

interface CatalogProps {
  forumId: string
  slug: string
  onOpen: (number: number) => void
}

export function BoardCatalog(props: CatalogProps & { onClose: () => void }) {
  const { t } = useI18n()
  const read = useForumQueries()
  const store = useForumController()
  const board = useBoardInfo()
  const loadingMore = useLoadingMore()
  const titleId = createUniqueId()
  let dialog!: HTMLDialogElement
  let body!: HTMLDivElement
  let sentinel!: HTMLDivElement
  onMount(() => dialog.showModal())
  onCleanup(() => dialog.close())
  createEffect(() => {
    if (board()?.next == null) return
    observeLoadMore(sentinel, store.loadMoreThreads, body)
  })

  return (
    <dialog
      ref={dialog}
      data-board-catalog=""
      aria-labelledby={titleId}
      class={dialogVariants()}
      onCancel={(event) => {
        event.preventDefault()
        props.onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <header class={headerVariants()}>
        <h2 id={titleId} class="text-xl font-semibold">{t('board.catalog.title')}</h2>
        <Button size="sm" onClick={props.onClose}>{t('settings.close')}</Button>
      </header>
      <div ref={body} class={bodyVariants()}>
        <Show when={read.catalogRowIds().length > 0} fallback={<p class="py-4 text-center text-secondary">{t('board.catalog.empty')}</p>}>
          <div class={gridVariants()}>
            <IncrementalList each={read.catalogRowIds()} revision={0} key={(id) => id}>
              {(id) => <CatalogThread id={id()} forumId={props.forumId} slug={props.slug} onOpen={props.onOpen} />}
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
    </dialog>
  )
}

function CatalogThread(props: CatalogProps & { id: string }) {
  const { t, postTextLocale } = useI18n()
  const { threadPath } = useRoutes()
  const read = useForumQueries()
  const thread = useThreadModel(props.id)
  const op = usePostSource(() => thread()?.opId ?? '')
  const hidden = () => op()?.locallyHidden
  const status = () => {
    if (hidden()) {
      const reason = op()?.locallyHidden ? op()?.hideRuleName : null
      return reason ? `${t('post.hidden')} (${reason})` : t('post.hidden')
    }
    return thread()?.deleted || op()?.deleted ? t('post.deleted') : ''
  }
  const image = () => {
    if (hidden()) return undefined
    const items = op()?.media
    const media = items?.find((item) => item.banned || !item.missing && item.mime.startsWith('image/'))
      ?? items?.find((item) => !item.missing && item.mime.startsWith('video/'))
    return media?.banned ? '/static/banned_media.png' : media?.thumbUrl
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
          <Show when={image()} keyed>
            {(url) => <img class={imageVariants()} src={url} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true }} />}
          </Show>
          <div class="flex flex-col gap-1 px-2.5 py-2">
            <div class="text-center text-sm text-secondary">{t('thread.posts', { n: thread().postCount })}</div>
            <Show when={status()}>
              {(label) => <span class="text-md text-secondary [overflow-wrap:anywhere]">{label()}</span>}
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
