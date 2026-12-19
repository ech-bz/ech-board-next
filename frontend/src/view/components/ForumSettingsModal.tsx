import { createEffect, createSignal, Show } from 'solid-js'
import { useI18n } from '../i18n'
import { Button } from './Button'
import { Field } from './Field'
import { Modal } from './Modal'

export function ForumSettingsModal(props: {
  title: string
  powBits: number
  busy: boolean
  allowed: boolean
  onSaveTitle: (title: string) => void
  onSavePowBits: (bits: number) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [title, setTitle] = createSignal(props.title)
  const [powBits, setPowBits] = createSignal(String(props.powBits))
  createEffect(() => setPowBits(String(props.powBits)))

  const bitsValue = () => powBits().trim() ? Number(powBits()) : NaN
  const canSavePowBits = () => {
    const bits = bitsValue()
    return props.allowed && !props.busy && Number.isInteger(bits) && bits >= 0 && bits <= 255 && bits !== props.powBits
  }
  const submitTitle = (event: SubmitEvent) => {
    event.preventDefault()
    if (!props.busy && props.allowed && title().trim()) props.onSaveTitle(title().trim())
  }
  const submitPowBits = (event: SubmitEvent) => {
    event.preventDefault()
    if (canSavePowBits()) props.onSavePowBits(bitsValue())
  }

  return (
    <Modal title={t('mod.manageForum')} onClose={props.onClose}>
      <Show when={props.allowed} fallback={
        <div class="flex flex-col gap-4">
          <div class="flex flex-col gap-2">
            <div class="font-bold">{t('forum.title')}</div>
            <p class="whitespace-pre-wrap break-words text-md text-secondary">{props.title || '—'}</p>
          </div>
          <div class="flex flex-col gap-2">
            <div class="font-bold">{t('forum.powBits')}</div>
            <p class="text-md text-secondary">{props.powBits}</p>
          </div>
        </div>
      }>
        <form class="flex flex-col gap-4" aria-label={t('forum.title')} onSubmit={submitTitle}>
          <label class="flex flex-col gap-2">
            <span>{t('forum.title')}</span>
            <Field value={title()} autofocus required disabled={props.busy} onInput={(event) => setTitle(event.currentTarget.value)} />
          </label>
          <div class="flex justify-end gap-2">
            <Button onClick={props.onClose}>{t('mod.cancel')}</Button>
            <Button type="submit" disabled={props.busy || !title().trim()}>
              {props.busy ? t('common.loading') : t('mod.save')}
            </Button>
          </div>
        </form>
        <form class="mt-4 flex flex-col gap-4 border-t border-separator pt-4" aria-label={t('forum.powBits')} onSubmit={submitPowBits}>
          <label class="flex flex-col gap-2">
            <span>{t('forum.powBits')}</span>
            <Field type="number" min={0} max={255} step={1} required disabled={props.busy} value={powBits()} onInput={(event) => setPowBits(event.currentTarget.value)} />
          </label>
          <div class="flex justify-end">
            <Button type="submit" disabled={!canSavePowBits()}>
              {props.busy ? t('common.loading') : t('mod.save')}
            </Button>
          </div>
        </form>
      </Show>
    </Modal>
  )
}
