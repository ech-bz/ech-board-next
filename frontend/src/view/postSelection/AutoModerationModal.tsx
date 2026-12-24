import { createMemo, createSignal } from 'solid-js'
import type { BanScope } from '../../model/rules/permissions'
import type { RoleKind } from '../../model/rules/roles'
import { BanModal } from '../components/BanModal'
import { useI18n } from '../i18n'

export interface AutoModerationRule {
  zeroPrefix: boolean
  words: string[]
  scope: BanScope
  durationMs: number
  reason: string
}

export function AutoModerationModal(props: {
  roleKinds: RoleKind[]
  busy: boolean
  rule?: AutoModerationRule
  onClose: () => void
  onApply: (rule: AutoModerationRule) => void
}) {
  const { t } = useI18n()
  const [zeroPrefix, setZeroPrefix] = createSignal(props.rule?.zeroPrefix ?? true)
  const [triggers, setTriggers] = createSignal(props.rule?.words.join('\n') ?? '')
  const words = createMemo(() => triggers().toLowerCase().split(/[,\n]/).map((word) => word.trim()).filter(Boolean))

  return (
    <BanModal
      roleKinds={props.roleKinds}
      txid={null}
      mode="automatic"
      title={t(props.rule ? 'tx.autoEdit' : 'tx.autoModeration')}
      submitLabel={t(props.rule ? 'mod.save' : 'tx.autoStart')}
      initial={props.rule}
      busy={props.busy || (!zeroPrefix() && !words().length)}
      onClose={props.onClose}
      onBan={(scope, durationMs, reason) => props.onApply({ zeroPrefix: zeroPrefix(), words: words(), scope, durationMs, reason })}
    >
      <div class="mb-4 flex flex-col gap-2">
        <p class="text-sm text-secondary">{t('tx.autoScopeHint')}</p>
        <label class="flex items-center gap-2">
          <input type="checkbox" checked={zeroPrefix()} onChange={(event) => setZeroPrefix(event.currentTarget.checked)} />
          {t('tx.autoZeroPrefix')}
        </label>
        <label class="flex flex-col gap-1">
          {t('tx.autoTriggers')}
          <textarea
            class="min-h-20 resize-y rounded-adj-md bg-panel2 px-3 py-2 text-fg"
            rows={3}
            value={triggers()}
            onInput={(event) => setTriggers(event.currentTarget.value)}
          />
        </label>
      </div>
    </BanModal>
  )
}
