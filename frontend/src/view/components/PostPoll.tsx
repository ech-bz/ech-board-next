import { createSignal, createUniqueId, Index, Show } from 'solid-js'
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
        <fieldset class="m-0 mt-2 flex min-w-0 flex-col gap-1.5 rounded-md border border-separator p-2" disabled={props.post.voteStatus !== undefined}>
          <legend class="max-w-full wrap-anywhere px-1 text-md text-secondary">{props.post.pollTitle ?? t('poll.title')}</legend>
          <Index each={props.post.pollChoices}>
            {(choice, index) => (
              <label class="flex min-w-0 items-center gap-2 rounded-md bg-panel2 px-2 py-1.5 text-md">
                <Show when={props.post.voteStatus !== 'voted'}>
                  <input
                    class="shrink-0"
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
                <span class="min-w-0 flex-1 wrap-anywhere">{choice().text ?? t('poll.choice', { n: index + 1 })}</span>
                <span class="shrink-0 text-secondary tabular-nums" aria-label={t('poll.votes', { n: choice().count.toLocaleString(lang()) })}>
                  {choice().count.toLocaleString(lang())}
                </span>
              </label>
            )}
          </Index>
          <Show when={poll().minPosts > 0}>
            <div class="text-sm text-secondary">{t('poll.minimumRequired', { n: poll().minPosts.toLocaleString(lang()) })}</div>
          </Show>
          <Show
            when={props.post.voteStatus === 'voted'}
            fallback={<Button class="self-start" size="xs" disabled={!choices().length || props.post.voteStatus === 'pending'} onClick={() => void submit()}>{t('poll.vote')}</Button>}
          >
            <div class="text-sm text-secondary" role="status">{t('poll.voted')}</div>
          </Show>
        </fieldset>
      )}
    </Show>
  )
}
