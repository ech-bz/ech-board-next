import { cva } from 'class-variance-authority'
import { For, Show } from 'solid-js'
import type { Thread } from '../../model/entities/thread'
import { forumKey } from '../../model/selectors/forum'
import { useForumController, useForumModel, useForumQueries } from '../bindings/forum'
import { useI18n } from '../i18n'
import { useRoutes } from '../route'
import { Button } from './Button'
import { PostBody, postVariants, type PostViewCtx } from './Post'
import { SelectionCheckbox, type SelectionCheckboxProps } from './SelectionCheckbox'

const separatorVariants = cva('-ml-[var(--post-list-padding-left)] -mr-[var(--post-list-padding-right)] h-0.5 bg-secondary/40 bg-clip-content px-2', {
  variants: {
    compact: {
      true: 'my-3 has-[+[data-hidden-thread]]:bg-transparent',
      false: 'my-5',
    },
  },
})
const hiddenLabelVariants = cva('cursor-pointer px-0.5 text-lg leading-none italic text-secondary')
const postsColumnVariants = cva('flex w-fit max-w-full flex-col')
const actionRowVariants = cva('flex items-center gap-2 max-w-post')
const skippedVariants = cva('text-sm text-secondary')
const spacerVariants = cva('flex-1')

export function ThreadPreview(props: {
  id: string
  ctx: PostViewCtx
  active: boolean
  slug?: string
  onOpen: (number: number) => void
  selectable: boolean
  selected: boolean
  onSelect: (shift: boolean) => void
}) {
  const { threadPath } = useRoutes()
  const { t, hideThreadsCompletely } = useI18n()
  const store = useForumController()
  const model = useForumModel()
  const read = useForumQueries()
  const post = () => model.scopes[forumKey(props.ctx.forumId)]?.entities.threads[props.id]
  const opSource = () => read.get(post()?.opId ?? '', props.ctx.forumId)
  const op = () => {
    const source = opSource()
    return source?.locallyVisible ? source : undefined
  }
  const threadSelection = (number: number): SelectionCheckboxProps => ({
    label: t('ui.threadLabel', { n: number }),
    checked: props.selected,
    onToggle: props.onSelect,
  })
  const selectionCardClass = () => postVariants({
    selected: props.selected,
    deleted: post()?.deleted || opSource()?.deleted,
    class: 'flex items-center gap-1.5',
  })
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
              <section data-hidden-thread="">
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
            <section data-post-column="">
              <div class={postsColumnVariants()}>
                <Show when={op()} fallback={
                  <Show when={props.selectable}>
                    <div class={selectionCardClass()}>
                      <SelectionCheckbox {...threadSelection(row().number)} />
                      <span class="text-sm text-secondary">{t('ui.threadLabel', { n: row().number })}</span>
                    </div>
                  </Show>
                }>
                  {(view) => (
                    <PostBody
                      post={view()}
                      ctx={props.ctx}
                      threadClosed={row().closed}
                      threadBroom={row().opAdmin}
                      pinned={row().isPinned}
                      topic={row().topic}
                      slug={props.slug}
                      threadNum={row().number}
                      previewOrdinal={row().previewOrdinals.get(view().number) ?? null}
                      active={props.active}
                      selection={props.selectable ? threadSelection(row().number) : undefined}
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
                    href={props.slug ? threadPath(props.ctx.forumId, props.slug, row().number) : undefined}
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
                <For each={row().replyIds}>
                  {(id) => <ThreadPreviewReply id={id} row={row()} slug={props.slug} ctx={props.ctx} active={props.active} />}
                </For>
              </div>
            </section>
          </Show>
          <div class={separatorVariants({ compact: row().locallyHidden })} />
        </Show>
      )}
    </Show>
  )
}

function ThreadPreviewReply(props: { id: string; row: Thread; slug?: string; ctx: PostViewCtx; active: boolean }) {
  const read = useForumQueries()
  return (
    <Show when={read.get(props.id, props.ctx.forumId)}>
      {(entry) => (
        <PostBody
          post={entry()}
          ctx={props.ctx}
          threadClosed={props.row.closed}
          threadBroom={props.row.opAdmin}
          slug={props.slug}
          threadNum={props.row.number}
          previewOrdinal={props.row.previewOrdinals.get(entry().number) ?? null}
          active={props.active}
          boardPage
        />
      )}
    </Show>
  )
}
