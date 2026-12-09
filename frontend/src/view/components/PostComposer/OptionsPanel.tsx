import { cva } from 'class-variance-authority'
import { createSignal, createUniqueId, For, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import type { PollDraft } from '../../../model/rules/poll'
import type { RoleKind, RoleOption } from '../../../model/rules/roles'
import { useI18n } from '../../i18n'
import { PollIcon } from '../../icons/PollIcon'
import { Button } from '../Button'
import { Field } from '../Field'
import { BbToolbar } from './BbToolbar'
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
  onInsertTag: (tag: string) => void
}

export function OptionsPanel(props: OptionsPanelProps) {
  const { t } = useI18n()
  const tripcodeListId = createUniqueId()
  const [pollOpen, setPollOpen] = createSignal(false)
  const applyPoll = (poll: PollDraft | null) => {
    props.onPollChange(poll)
    setPollOpen(false)
  }
  return (
    <div class={optionsPanelVariants()}>
      <Show when={!props.isEdit}>
        <div class={optionsRowVariants()}>
          <Button
            intent="neutral"
            class="h-[calc(1lh+var(--spacing)*4)] max-w-[min(50%,16rem)] shrink-0 py-0! font-normal"
            classList={{ 'px-[calc(0.5lh-var(--spacing))]!': props.poll !== null }}
            aria-haspopup="dialog"
            onClick={() => setPollOpen(true)}
          >
            <Show when={props.poll} fallback={t('poll.title')}>
              {(poll) => (
                <>
                  <span class="inline-flex size-6 shrink-0 items-center justify-center rounded-adj-sm bg-panel3">
                    <PollIcon width={16} height={16} aria-hidden="true" />
                  </span>
                  <span class="min-w-0 truncate">
                    <Show when={poll().title.trim()} fallback={t('poll.title')}>
                      {(title) => <><span class="sr-only">{t('poll.title')} </span>{title()}</>}
                    </Show>
                  </span>
                </>
              )}
            </Show>
          </Button>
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
        <Show when={pollOpen()}>
          <Portal>
            <PollEditorModal poll={props.poll} onApply={applyPoll} onClose={() => setPollOpen(false)} />
          </Portal>
        </Show>
      </Show>
      <BbToolbar onInsertTag={props.onInsertTag} />
    </div>
  )
}
