import { Show, type JSX } from 'solid-js'
import { useI18n } from '../i18n'
import { BroomIcon } from '../icons/BroomIcon'
import { LockIcon } from '../icons/LockIcon'
import { PinIcon } from '../icons/PinIcon'

export function PostStatus(props: { deleted?: JSX.Element; broom?: boolean; closed?: boolean; pinned?: boolean }) {
  const { t } = useI18n()
  return (
    <>
      <Show when={props.deleted}>
        <span class="text-xs font-semibold uppercase tracking-wide text-danger">{props.deleted}</span>
      </Show>
      <Show when={props.broom}>
        <BroomIcon width={16} height={16} class="inline-flex size-4 flex-none align-middle text-[#ff6600]" role="img" aria-label={t('settings.thread.admin')} />
      </Show>
      <Show when={props.closed}>
        <LockIcon width={16} height={16} class="inline-flex size-4 flex-none align-middle text-danger" role="img" aria-label={t('settings.thread.closed')} />
      </Show>
      <Show when={props.pinned}>
        <PinIcon width={16} height={16} class="inline-flex size-4 flex-none align-middle text-success" role="img" aria-label={t('settings.thread.pinned')} />
      </Show>
    </>
  )
}
