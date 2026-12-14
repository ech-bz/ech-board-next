import { cva } from 'class-variance-authority'
import { Show } from 'solid-js'
import type { Thread } from '../../model/entities/thread'
import { useForumController, useForumQueries, usePostModel, usePostSource, useThreadModel } from '../bindings/forum'
import { useI18n } from '../i18n'
import { useRoutes } from '../route'
import { Button } from './Button'
import { PostBody } from './Post'

const sectionVariants = cva('pr-3.5')
const separatorVariants = cva('my-3 -ml-[var(--board-list-padding-left)] -mr-[var(--board-list-padding-right)] h-px bg-separator bg-clip-content px-2')
const hiddenLabelVariants = cva('cursor-pointer px-0.5 text-lg leading-none italic text-secondary')
const postsColumnVariants = cva('flex w-fit max-w-full flex-col')
const actionRowVariants = cva('flex items-center gap-2 max-w-post')
const skippedVariants = cva('text-sm text-secondary')
const spacerVariants = cva('flex-1')

export function ThreadPreview(props: {
  id: string
  forumId: string
  slug?: string
  onOpen: (number: number) => void
}) {
  const { threadPath } = useRoutes()
  const { t, hideThreadsCompletely } = useI18n()
  const store = useForumController()
  const read = useForumQueries()
  const post = useThreadModel(props.id)
  const op = usePostSource(() => post()?.opId ?? '')
  const ctx = () =>
    read.info()
      ? { relayUrl: read.info()!.relayUrl, forumId: read.info()!.forumId, boardId: read.info()!.boardId }
      : null
  const opView = () => {
    const post = op()
    const context = ctx()
    return post && context ? { post: post, ctx: context } : null
  }
  const hide = () => {
    store.setThreadHidden(props.id, true)
  }
  return (
    <Show when={post()}>
      {(row) => (
        <Show when={!row().locallyHidden || !hideThreadsCompletely()}>
          <Show
            when={!row().locallyHidden}
            fallback={
              <section class={sectionVariants()}>
                <div
                  class={hiddenLabelVariants()}
                  onClick={() => {
                    store.setThreadHidden(props.id, false)
                  }}
                >
                  <em>
                    {t('thread.hidden', { num: row().number })}
                    {row().title ? ` (${row().title})` : ''}
                  </em>
                </div>
              </section>
            }
          >
            <section class={sectionVariants()} data-post-column="">
              <div class={postsColumnVariants()}>
                <Show when={opView()}>
                  {(view) => (
                    <PostBody
                      post={view().post}
                      ctx={view().ctx}
                      threadClosed={row().closed}
                      threadBroom={row().opAdmin}
                      pinned={row().isPinned}
                      topic={row().topic}
                      slug={props.slug}
                      threadNum={row().number}
                      boardPage
                    />
                  )}
                </Show>
                <div class={actionRowVariants()}>
                  <Show when={row().skipped > 0}>
                    <span class={skippedVariants()}>{t('thread.skipped', { n: row().skipped })}</span>
                  </Show>
                  <span class={spacerVariants()} />
                  <Button size="sm" intent="accent" onClick={hide}>
                    {t('thread.hide')}
                  </Button>
                  <Button
                    size="sm"
                    intent="accent"
                    href={props.slug ? threadPath(props.forumId, props.slug, row().number) : undefined}
                    onClick={(e) => {
                      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
                      e.preventDefault()
                      props.onOpen(row().number)
                    }}
                  >
                    {t('thread.open')}
                  </Button>
                </div>
              </div>
              <div class="pl-2 has-[article]:mt-2 min-[900px]:pl-4">
                {row().replyIds.map((id) => (
                  <ThreadPreviewReply id={id} row={row()} slug={props.slug} />
                ))}
              </div>
            </section>
          </Show>
          <div class={separatorVariants()} />
        </Show>
      )}
    </Show>
  )
}

function ThreadPreviewReply(props: { id: string; row: Thread; slug?: string }) {
  const read = useForumQueries()
  const post = usePostModel(props.id)
  const view = () => {
    const rec = post()
    if (!rec) return null
    const info = read.info()
    if (!info) return null
    return {
      post: rec,
      ctx: { relayUrl: info.relayUrl, forumId: info.forumId, boardId: info.boardId },
    }
  }
  return (
    <Show when={view()}>
      {(entry) => (
        <PostBody
          post={entry().post}
          ctx={entry().ctx}
          threadClosed={props.row.closed}
          threadBroom={props.row.opAdmin}
          slug={props.slug}
          threadNum={props.row.number}
          boardPage
        />
      )}
    </Show>
  )
}
