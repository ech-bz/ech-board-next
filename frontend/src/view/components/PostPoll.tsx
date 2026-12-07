import { createSignal, createUniqueId, Index, Show, type JSX } from 'solid-js'
import type { PostText, PostTextSpan } from '../../model/content/postText'
import type { Post } from '../../model/entities/post'
import { useForumController } from '../bindings/forum'
import { useErrors } from '../errors'
import { useI18n } from '../i18n'
import { Button } from './Button'

export function PostPoll(props: {
  post: Post
  forumId: string
  text: NonNullable<PostText['poll']>
  renderText: (span: PostTextSpan) => JSX.Element
}) {
  const { t } = useI18n()
  const { reportError } = useErrors()
  const controller = useForumController()
  const name = createUniqueId()
  const [choices, setChoices] = createSignal<string[]>([])
  const submit = async () => {
    try {
      await controller.vote(props.post.id, props.forumId, choices())
    } catch (error) {
      reportError(error)
    }
  }

  return (
    <Show when={props.post.poll}>
      {(poll) => (
        <fieldset class="m-0 mt-3 flex w-[min(22rem,calc(100vw_-_3rem))] min-w-0 max-w-full flex-col gap-2 border-0 p-0" disabled={props.post.voteStatus !== undefined}>
          <legend class="mb-2 max-w-full wrap-anywhere p-0 text-md font-semibold">{props.renderText(props.text.title)}</legend>
          <div class="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2 gap-y-2">
            <Index each={props.post.pollChoices}>
              {(choice, index) => {
                const own = () => props.post.myVote.includes(choice().hash)
                const text = () => props.text.choices[index]
                return (
                  <label class="col-span-3 grid grid-cols-subgrid items-center gap-y-0.5">
                    <span class="col-span-3 flex min-w-0 items-center gap-2 text-md" classList={{ 'text-accent': own() }}>
                      <Show when={props.post.voteStatus !== 'voted'}>
                        <input
                          class="shrink-0 accent-accent"
                          type={poll().multiple ? 'checkbox' : 'radio'}
                          name={name}
                          disabled={choice().text === null}
                          checked={choices().includes(choice().hash)}
                          onChange={(e) => {
                            const { hash } = choice()
                            if (!poll().multiple) setChoices([hash])
                            else if (e.currentTarget.checked) setChoices((items) => [...items, hash])
                            else setChoices((items) => items.filter((item) => item !== hash))
                          }}
                        />
                      </Show>
                      <span class="min-w-0 wrap-anywhere">{props.renderText(text().label)}</span>
                      <Show when={own()}>
                        <span class="sr-only">{t('poll.myChoice')}</span>
                      </Show>
                    </span>
                    <span class="text-right text-sm tabular-nums text-secondary">{props.renderText(text().percent)}</span>
                    <span class="h-1 w-full overflow-hidden rounded-full bg-chip" aria-hidden="true">
                      <span
                        class="block h-full rounded-full"
                        classList={{ 'bg-accent': own(), 'bg-secondary': !own() }}
                        style={{ width: `${choice().share * 100}%` }}
                      />
                    </span>
                    <span class="text-right text-sm tabular-nums text-secondary" aria-label={t('poll.votes', { n: text().count.value })}>
                      {props.renderText(text().count)}
                    </span>
                  </label>
                )
              }}
            </Index>
          </div>
          <Show when={props.text.minimum.value}>
            <div class="text-sm text-secondary">{props.renderText(props.text.minimum)}</div>
          </Show>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm text-secondary">{props.renderText(props.text.total)}</span>
            <Show when={props.text.vote.value} fallback={
              <Show when={props.text.voted.value}>
                <span class="text-sm text-secondary" role="status">{props.renderText(props.text.voted)}</span>
              </Show>
            }>
              <Button size="xs" disabled={!choices().length || props.post.voteStatus === 'pending'} onClick={() => void submit()}>{props.renderText(props.text.vote)}</Button>
            </Show>
          </div>
        </fieldset>
      )}
    </Show>
  )
}
