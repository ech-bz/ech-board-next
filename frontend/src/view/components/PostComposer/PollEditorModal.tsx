import { createMemo, createSignal, createUniqueId, Index, onCleanup, onMount, Show } from 'solid-js'
import { MAX_POLL_CHOICES, pollDraftError, type PollDraft } from '../../../model/rules/poll'
import { useI18n } from '../../i18n'
import { XIcon } from '../../icons/XIcon'
import { Button } from '../Button'
import { Field } from '../Field'

export function PollEditorModal(props: {
  poll: PollDraft | null
  onApply: (poll: PollDraft | null) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const titleId = createUniqueId()
  const [draft, setDraft] = createSignal<PollDraft>(props.poll ?? { title: '', choices: ['', ''], multiple: false, minPosts: '0' })
  const error = createMemo(() => pollDraftError(draft()))
  const errorMessage = () => {
    const issue = error()
    return issue === 'incomplete' ? null : issue
  }
  let dialog!: HTMLDialogElement

  onMount(() => dialog.showModal())
  onCleanup(() => dialog.close())

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      class="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_1.5rem)] max-w-md overflow-hidden rounded-adj-lg border border-separator bg-panel1 p-0 text-fg backdrop:bg-scrim open:flex open:flex-col"
      onCancel={(event) => {
        event.preventDefault()
        props.onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
      onPaste={(event) => event.stopPropagation()}
    >
      <header class="flex shrink-0 items-center justify-between gap-3 border-b border-separator px-4 py-2.5">
        <h2 id={titleId} class="text-xl font-semibold">{t('poll.title')}</h2>
        <Button size="sm" onClick={props.onClose}>{t('settings.close')}</Button>
      </header>
      <form class="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-4" onSubmit={(event) => {
        event.preventDefault()
        if (!error()) props.onApply(draft())
      }}>
        <label class="flex flex-col gap-1.5 text-md text-secondary">
          {t('poll.question')}
          <Field type="text" value={draft().title} onInput={(event) => {
            const title = event.currentTarget.value
            setDraft((poll) => ({ ...poll, title }))
          }} />
        </label>
        <fieldset class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
          <legend class="mb-1.5 text-md text-secondary">{t('poll.answers')}</legend>
          <Index each={draft().choices}>
            {(choice, index) => (
              <div class="flex items-center gap-1.5">
                <Field
                  type="text"
                  grow="min-w-0"
                  value={choice()}
                  aria-label={t('poll.choice', { n: index + 1 })}
                  placeholder={t('poll.choice', { n: index + 1 })}
                  onInput={(event) => {
                    const value = event.currentTarget.value
                    setDraft((poll) => ({ ...poll, choices: poll.choices.map((item, i) => i === index ? value : item) }))
                  }}
                />
                <Show when={draft().choices.length > 2}>
                  <Button
                    size="xs"
                    aria-label={t('poll.removeChoice', { n: index + 1 })}
                    onClick={() => setDraft((poll) => ({ ...poll, choices: poll.choices.filter((_, i) => i !== index) }))}
                  >
                    <XIcon width={16} height={16} aria-hidden="true" />
                  </Button>
                </Show>
              </div>
            )}
          </Index>
          <Button
            size="xs"
            class="self-start"
            disabled={draft().choices.length >= MAX_POLL_CHOICES}
            onClick={() => setDraft((poll) => ({ ...poll, choices: [...poll.choices, ''] }))}
          >{t('poll.addChoice')}</Button>
        </fieldset>
        <div class="flex flex-col gap-1.5 text-md text-secondary">
          <label class="flex items-center gap-1.5">
            <input type="checkbox" checked={draft().multiple} onChange={(event) => {
              const multiple = event.currentTarget.checked
              setDraft((poll) => ({ ...poll, multiple }))
            }} />
            {t('poll.multiple')}
          </label>
          <label class="flex items-center justify-between gap-2">
            {t('poll.minimum')}
            <Field
              type="number"
              inputmode="numeric"
              min="0"
              step="1"
              class="w-24 shrink-0"
              value={draft().minPosts}
              onInput={(event) => {
                const minPosts = event.currentTarget.value
                setDraft((poll) => ({ ...poll, minPosts }))
              }}
            />
          </label>
        </div>
        <Show when={errorMessage()}>
          {(message) => <p class="text-sm text-secondary" aria-live="polite">{t(message())}</p>}
        </Show>
        <div class="flex flex-wrap justify-end gap-2">
          <Show when={props.poll}>
            <Button class="mr-auto" intent="danger" onClick={() => props.onApply(null)}>{t('poll.remove')}</Button>
          </Show>
          <Button type="submit" disabled={error() !== null}>{t(props.poll ? 'mod.save' : 'poll.attach')}</Button>
        </div>
      </form>
    </dialog>
  )
}
