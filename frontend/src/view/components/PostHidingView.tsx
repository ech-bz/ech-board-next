import { createSignal, For, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { postHideRuleInput, type PostHideRule, type PostHideRuleError, type PostHideRuleInput } from '../../model/rules/postHiding'
import { useForumController, useForumModel } from '../bindings/forum'
import { useI18n } from '../i18n'
import type { MessageKey } from '../i18n/ru'
import { Button } from './Button'
import { Field } from './Field'

const errors: Record<PostHideRuleError, MessageKey> = {
  title: 'settings.hideRules.titleRequired',
  conditions: 'settings.hideRules.conditionRequired',
  pattern: 'settings.hideRules.invalidPattern',
}

export function PostHidingView() {
  const { t } = useI18n()
  const model = useForumModel()
  const controller = useForumController()
  const [editing, setEditing] = createSignal<number | 'new' | null>(null)
  const close = () => setEditing(null)

  return (
    <div class="flex max-w-settings flex-col gap-4 p-6">
      <p class="text-secondary">{t('settings.hideRules.matchAll')}</p>
      <Show when={model.preferences.postHideRules.length > 0}>
        <ul class="divide-y divide-separator rounded-adj-lg bg-panel1 px-3">
          <For each={model.preferences.postHideRules}>
            {(rule) => (
              <li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span class="min-w-0 flex-1 break-words">{rule.title}</span>
                <div class="flex gap-2">
                  <Button size="xs" onClick={() => setEditing(rule.id)}>{t('mod.edit')}</Button>
                  <Button size="xs" intent="danger" onClick={() => {
                    controller.removePostHideRule(rule.id)
                    if (editing() === rule.id) close()
                  }}>{t('mod.delete')}</Button>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={editing()} keyed fallback={
        <Button class="self-start" onClick={() => setEditing('new')}>{t('settings.hideRules.add')}</Button>
      }>
        {(id) => (
          <RuleEditor rule={model.preferences.postHideRules.find((rule) => rule.id === id)} onClose={close} />
        )}
      </Show>
    </div>
  )
}

function RuleEditor(props: { rule?: PostHideRule; onClose: () => void }) {
  const { t } = useI18n()
  const controller = useForumController()
  const [draft, setDraft] = createStore<PostHideRuleInput>(props.rule ? postHideRuleInput(props.rule) : {
    title: '', name: '', tripcode: '', ai: false, art: false, text: '',
  })
  const [error, setError] = createSignal<PostHideRuleError | null>(null)

  return (
    <form class="flex flex-col gap-3 rounded-adj-lg bg-panel1 p-4" onSubmit={(event) => {
      event.preventDefault()
      const failure = controller.savePostHideRule(props.rule?.id ?? null, draft)
      if (failure) setError(failure)
      else props.onClose()
    }}>
      <label class="flex flex-col gap-1">
        <span>{t('settings.hideRules.title')}</span>
        <Field bordered required value={draft.title} onInput={(event) => setDraft('title', event.currentTarget.value)} />
      </label>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="flex min-w-0 flex-col gap-1">
          <span>{t('settings.hideRules.name')}</span>
          <Field bordered value={draft.name} onInput={(event) => setDraft('name', event.currentTarget.value)} />
        </label>
        <label class="flex min-w-0 flex-col gap-1">
          <span>{t('settings.hideRules.tripcode')}</span>
          <Field bordered value={draft.tripcode} onInput={(event) => setDraft('tripcode', event.currentTarget.value)} />
        </label>
      </div>
      <label class="flex items-center gap-2">
        <input type="checkbox" class="accent-accent" checked={draft.ai} onChange={(event) => setDraft('ai', event.currentTarget.checked)} />
        <span>{t('settings.hideRules.ai')}</span>
      </label>
      <label class="flex items-center gap-2">
        <input type="checkbox" class="accent-accent" checked={draft.art} onChange={(event) => setDraft('art', event.currentTarget.checked)} />
        <span>{t('settings.hideRules.art')}</span>
      </label>
      <label class="flex flex-col gap-1">
        <span>{t('settings.hideRules.text')}</span>
        <Field bordered class="font-mono" placeholder="/pattern/i" spellcheck={false} aria-invalid={error() === 'pattern'} value={draft.text} onInput={(event) => {
          setDraft('text', event.currentTarget.value)
          if (error() === 'pattern') setError(null)
        }} />
      </label>
      <Show when={error()}>
        {(failure) => <p role="alert" class="text-danger">{t(errors[failure()])}</p>}
      </Show>
      <div class="flex justify-end gap-2">
        <Button size="sm" onClick={props.onClose}>{t('settings.hideRules.cancel')}</Button>
        <Button size="sm" type="submit">{t('settings.hideRules.save')}</Button>
      </div>
    </form>
  )
}
