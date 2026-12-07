import type { Failure } from '../../model/errors'
import { useErrors } from '../errors'
import { cva } from 'class-variance-authority'
import { Show } from 'solid-js'
import { useI18n } from '../i18n'

const wrapVariants = cva('flex min-h-dvh items-center justify-center p-8 text-secondary', {
  variants: {
    loading: { true: 'bg-forum-pattern' },
  },
})

export function StateScreen(props: { error?: Failure | null }) {
  const { t } = useI18n()
  const { errorMessage } = useErrors()
  return (
    <div class={wrapVariants({ loading: !props.error })}>
      <Show when={props.error} fallback={t('ui.loading')}>
        {(message) => <>{errorMessage(message())}</>}
      </Show>
    </div>
  )
}
