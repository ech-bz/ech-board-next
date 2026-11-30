import { cva } from 'class-variance-authority'
import { createSignal } from 'solid-js'
import { useI18n } from '../i18n'
import { Button } from './Button'
import { Field } from './Field'
import { Modal } from './Modal'

const minPostsFormVariants = cva('flex flex-col gap-4')
const minPostsActionsVariants = cva('flex justify-end gap-2')

export function ThreadMinPostsModal(props: {
  threadId: string
  initial: number
  busy: boolean
  onSave: (threadId: string, value: number) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [text, setText] = createSignal(String(props.initial))
  const value = () => Number.parseInt(text(), 10)
  const valid = () => !Number.isNaN(value()) && value() >= 0
  return (
    <Modal title={t('mod.minPosts')} onClose={props.onClose}>
      <div class={minPostsFormVariants()}>
        <Field as="input" type="number" min="0" grow="basis-full" value={text()} autofocus onInput={(e) => setText(e.currentTarget.value)} />
        <div class={minPostsActionsVariants()}>
          <Button disabled={props.busy} onClick={props.onClose}>
            {t('mod.cancel')}
          </Button>
          <Button disabled={props.busy || !valid()} onClick={() => props.onSave(props.threadId, value())}>
            {t('mod.save')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
