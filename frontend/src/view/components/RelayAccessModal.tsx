import { Show } from 'solid-js'
import { relayAccessPrompt } from '../../controller/io/ech/access'
import { useI18n } from '../i18n'
import { Modal } from './Modal'
import { ProgressRing } from './ProgressRing'

export function RelayAccessModal() {
  const { t } = useI18n()
  return (
    <Show when={relayAccessPrompt()} keyed>
      {(prompt) => (
        <div classList={{ invisible: !prompt.interactive() }} inert={!prompt.interactive()}>
          <Modal title={t('relay.accessTitle')} onClose={prompt.cancel}>
            <div class="flex flex-col gap-4">
              <Show when={prompt.connecting()} fallback={
                <p>{t('relay.accessPrompt')} <strong>{new URL(prompt.relay).host}</strong></p>
              }>
                <p class="flex items-center gap-2" role="status">
                  <ProgressRing progress={0.25} class="shrink-0 motion-reduce:animate-none" />
                  {t('relay.accessConnecting', { host: new URL(prompt.relay).host })}
                </p>
              </Show>
              <iframe
                ref={prompt.attach}
                class="h-52 w-full border-0"
                hidden={prompt.connecting()}
                src={prompt.href}
                title={t('relay.accessTitle')}
                sandbox="allow-forms allow-scripts allow-same-origin"
                referrerpolicy="no-referrer"
              />
            </div>
          </Modal>
        </div>
      )}
    </Show>
  )
}
