import { onCleanup, Show } from 'solid-js'
import { relayAccessPrompt } from '../../controller/io/ech/access'
import { useI18n } from '../i18n'

export function RelayAccessOverlay() {
  const { t } = useI18n()
  return (
    <Show when={relayAccessPrompt()} keyed>
      {(prompt) => {
        const visible = () => prompt.stage() === 'interactive'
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
            class="pointer-events-none fixed inset-0 z-modal bg-scrim"
            classList={{ invisible: !visible() }}
            inert={!visible()}
          >
            <iframe
              ref={prompt.attach}
              class="pointer-events-auto block h-dvh w-full border-0 bg-transparent scheme-light-dark"
              src={prompt.href}
              title={t('relay.accessTitle')}
              sandbox="allow-forms allow-scripts allow-same-origin"
              referrerpolicy="no-referrer"
            />
            <p class="absolute inset-x-0 top-[calc(12px+env(safe-area-inset-top,0px))] text-center text-md text-scrim-fg" role="status">
              {t('relay.accessChallengeNumber', { number: prompt.challengeNumber() })}
            </p>
          </div>
        )
      }}
    </Show>
  )
}
