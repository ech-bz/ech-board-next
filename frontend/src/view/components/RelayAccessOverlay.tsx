import { onCleanup, Show } from 'solid-js'
import { relayAccessPrompt } from '../../controller/io/ech/access'
import { useI18n } from '../i18n'

export function RelayAccessOverlay() {
  const { t } = useI18n()
  return (
    <Show when={relayAccessPrompt()} keyed>
      {(prompt) => {
        const visible = () => prompt.interactive() && !prompt.connecting()
        const dismiss = (event: KeyboardEvent) => {
          if (event.key !== 'Escape' || !visible()) return
          event.preventDefault()
          event.stopPropagation()
          prompt.cancel()
        }
        window.addEventListener('keydown', dismiss, true)
        onCleanup(() => window.removeEventListener('keydown', dismiss, true))

        return (
          <div
            class="fixed inset-0 z-modal grid place-items-center bg-scrim p-4"
            classList={{ invisible: !visible() }}
            inert={!visible()}
            onClick={(event) => {
              if (event.target === event.currentTarget) prompt.cancel()
            }}
          >
            <iframe
              ref={prompt.attach}
              class="h-[min(32rem,calc(100dvh_-_2rem))] w-full max-w-modal border-0 bg-transparent"
              src={prompt.href}
              title={t('relay.accessTitle')}
              sandbox="allow-forms allow-scripts allow-same-origin"
              referrerpolicy="no-referrer"
            />
          </div>
        )
      }}
    </Show>
  )
}
