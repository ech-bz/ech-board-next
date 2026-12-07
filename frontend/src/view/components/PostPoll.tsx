import { createMemo, createSignal, createUniqueId, Index, Show } from 'solid-js'
import type { Post } from '../../model/entities/post'
import { useForumController } from '../bindings/forum'
import { useErrors } from '../errors'
import { useI18n } from '../i18n'
import { Button } from './Button'

export function PostPoll(props: { post: Post; forumId: string }) {
  const { t, lang } = useI18n()
  const { reportError } = useErrors()
  const controller = useForumController()
  const name = createUniqueId()
  const [choices, setChoices] = createSignal<string[]>([])
  const percent = createMemo(() => new Intl.NumberFormat(lang(), { style: 'percent', maximumFractionDigits: 0 }))
  const submit = async () => {
    try {
      await controller.vote(props.post.id, props.forumId, choices())
    } catch (error) {
      reportError(error)
    }
  }

  return (
    <Show when={!props.post.hidden && props.post.poll}>
      {(poll) => (
        <fieldset class="m-0 mt-3 flex w-[min(22rem,calc(100vw_-_3rem))] min-w-0 max-w-full flex-col gap-2 border-0 p-0" disabled={props.post.voteStatus !== undefined}>
          <legend class="mb-2 max-w-full wrap-anywhere p-0 text-md font-semibold">{props.post.pollTitle ?? t('poll.title')}</legend>
          <div class="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2 gap-y-2">
            <Index each={props.post.pollChoices}>
              {(choice, index) => {
                const own = () => props.post.myVote.includes(choice().hash)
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
                      <span class="min-w-0 wrap-anywhere">{choice().text ?? t('poll.choice', { n: index + 1 })}</span>
                      <Show when={own()}>
                        <span class="sr-only">{t('poll.myChoice')}</span>
                      </Show>
                    </span>
                    <span class="text-right text-sm tabular-nums text-secondary">{percent().format(choice().share)}</span>
                    <span class="h-1 w-full overflow-hidden rounded-full bg-chip" aria-hidden="true">
                      <span
                        class="block h-full rounded-full"
                        classList={{ 'bg-accent': own(), 'bg-secondary': !own() }}
                        style={{ width: `${choice().share * 100}%` }}
                      />
                    </span>
                    <span class="text-right text-sm tabular-nums text-secondary" aria-label={t('poll.votes', { n: choice().count.toLocaleString(lang()) })}>
                      {choice().count.toLocaleString(lang())}
                    </span>
                  </label>
                )
              }}
            </Index>
          </div>
          <Show when={poll().minPosts > 0}>
            <div class="text-sm text-secondary">{t('poll.minimumRequired', { n: poll().minPosts.toLocaleString(lang()) })}</div>
          </Show>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm text-secondary">{t('poll.totalVotes', { n: props.post.pollTotalVotes.toLocaleString(lang()) })}</span>
            <Show when={props.post.voteStatus !== 'voted'} fallback={
              <Show when={!props.post.myVote.length}>
                <span class="text-sm text-secondary" role="status">{t('poll.voted')}</span>
              </Show>
            }>
              <Button size="xs" disabled={!choices().length || props.post.voteStatus === 'pending'} onClick={() => void submit()}>{t('poll.vote')}</Button>
            </Show>
          </div>
        </fieldset>
      )}
    </Show>
  )
}
