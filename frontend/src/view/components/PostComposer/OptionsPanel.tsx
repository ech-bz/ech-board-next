import { cva } from 'class-variance-authority'
import { createEffect, createSignal, createUniqueId, For, on, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import type { RelayEndpoint } from '../../../model/content/url'
import type { PollDraft } from '../../../model/rules/poll'
import type { RoleKind, RoleOption } from '../../../model/rules/roles'
import { useI18n } from '../../i18n'
import { MusicIcon } from '../../icons/MusicIcon'
import { PollIcon } from '../../icons/PollIcon'
import { Field } from '../Field'
import { IconButton } from '../IconButton'
import { BbToolbar } from './BbToolbar'
import { MusicSearchModal } from './MusicSearchModal'
import { PollEditorModal } from './PollEditorModal'

const optionsPanelVariants = cva('flex flex-col gap-1.5 rounded-adj-lg bg-glass2 p-2 glass')
const optionsRowVariants = cva('flex flex-wrap items-center gap-1.5')
const checkRowVariants = cva('flex flex-wrap gap-4 px-0.5')
const checkLabelVariants = cva('flex items-center gap-1.5 text-md text-secondary')

export interface OptionsPanelProps {
  isEdit: boolean
  isThread: boolean
  name: string
  onNameChange: (v: string) => void
  tripcodes: string[]
  sendAsKind: RoleKind
  onSendAsKindChange: (k: RoleKind) => void
  roles: RoleOption[]
  subject: string
  onSubjectChange: (v: string) => void
  withFlag: boolean
  onWithFlagChange: (v: boolean) => void
  stripExifOn: boolean
  onStripExifChange: (v: boolean) => void
  selfAdmin: boolean
  onSelfAdminChange: (v: boolean) => void
  poll: PollDraft | null
  onPollChange: (poll: PollDraft | null) => void
  musicRelay?: RelayEndpoint
  onAttachMusic: (file: File) => boolean
  onInsertTag: (tag: string) => void
}

export function OptionsPanel(props: OptionsPanelProps) {
  const { t } = useI18n()
  const tripcodeListId = createUniqueId()
  const [pollOpen, setPollOpen] = createSignal(false)
  const [musicOpen, setMusicOpen] = createSignal(false)
  createEffect(on(() => props.musicRelay, () => setMusicOpen(false), { defer: true }))
  const applyPoll = (poll: PollDraft | null) => {
    props.onPollChange(poll)
    setPollOpen(false)
  }
  return (
    <div class={optionsPanelVariants()}>
      <Show when={!props.isEdit}>
        <div class={optionsRowVariants()}>
          <Field as="input" grow="min-w-0" list={tripcodeListId} value={props.name} onInput={(e) => props.onNameChange(e.currentTarget.value)} placeholder={t('postForm.name')} />
          <datalist id={tripcodeListId}>
            <For each={props.tripcodes}>{(value) => <option value={value} />}</For>
          </datalist>
          <Field as="select" grow="min-w-0" value={props.sendAsKind} onInput={(e) => props.onSendAsKindChange(e.currentTarget.value as RoleKind)}>
            <For each={props.roles}>
              {(option) => (
                <option value={option.kind} title={option.esidHex}>
                  {t(option.labelKey)}
                </option>
              )}
            </For>
          </Field>
          <Show when={props.isThread}>
            <Field as="input" grow="basis-full" value={props.subject} onInput={(e) => props.onSubjectChange(e.currentTarget.value)} placeholder={t('postForm.subject')} />
          </Show>
        </div>
        <div class={checkRowVariants()}>
          <label class={checkLabelVariants()}>
            <input type="checkbox" checked={props.withFlag} onChange={(e) => props.onWithFlagChange(e.currentTarget.checked)} />
            {t('postForm.withFlag')}
          </label>
          <label class={checkLabelVariants()}>
            <input type="checkbox" checked={props.stripExifOn} onChange={(e) => props.onStripExifChange(e.currentTarget.checked)} />
            {t('postForm.stripExif')}
          </label>
          <Show when={props.isThread}>
            <label class={checkLabelVariants()}>
              <input type="checkbox" checked={props.selfAdmin} onChange={(e) => props.onSelfAdminChange(e.currentTarget.checked)} />
              {t('postForm.becomeAdmin')}
            </label>
          </Show>
        </div>
      </Show>
      <BbToolbar onInsertTag={props.onInsertTag} />
      <Show when={!props.isEdit}>
        <div class={optionsRowVariants()}>
          <IconButton
            size="md"
            shape="rounded"
            variant={props.poll ? undefined : 'glass'}
            classList={{ 'bg-accent': props.poll !== null }}
            title={props.poll?.title.trim() || t('poll.title')}
            aria-label={t('poll.title')}
            aria-haspopup="dialog"
            onClick={() => setPollOpen(true)}
          >
            <PollIcon width={18} height={18} stroke-width={4} classList={{ 'text-bg': props.poll !== null }} aria-hidden="true" />
          </IconButton>
          <Show when={props.musicRelay}>
            <IconButton
              size="md"
              shape="rounded"
              variant="glass"
              title={t('music.title')}
              aria-label={t('music.title')}
              aria-haspopup="dialog"
              onClick={() => setMusicOpen(true)}
            >
              <MusicIcon width={18} height={18} aria-hidden="true" />
            </IconButton>
          </Show>
        </div>
        <Show when={pollOpen()}>
          <Portal>
            <PollEditorModal poll={props.poll} onApply={applyPoll} onClose={() => setPollOpen(false)} />
          </Portal>
        </Show>
        <Show when={musicOpen() && props.musicRelay} keyed>
          {(relay) => (
            <Portal>
              <MusicSearchModal relay={relay} onAttach={props.onAttachMusic} onClose={() => setMusicOpen(false)} />
            </Portal>
          )}
        </Show>
      </Show>
    </div>
  )
}
