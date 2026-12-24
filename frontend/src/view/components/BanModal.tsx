import { cva } from 'class-variance-authority'
import { createSignal, For, onCleanup, Show, type JSX } from 'solid-js'
import { canBan, type BanScope } from '../../model/rules/permissions'
import type { RoleKind } from '../../model/rules/roles'
import { useI18n } from '../i18n'
import type { MessageKey } from '../i18n/ru'
import { Button } from './Button'
import { Field } from './Field'
import { Modal } from './Modal'

const sectionVariants = cva('mb-4')
const labelVariants = cva('mb-2 font-bold')
const rowVariants = cva('flex flex-wrap items-center gap-2')
const errorVariants = cva('mt-1 text-sm text-danger')

const DURATIONS: { key: MessageKey; ms: number }[] = [
  { key: 'ban.dur15m', ms: 15 * 60_000 },
  { key: 'ban.dur1h', ms: 3600_000 },
  { key: 'ban.dur1d', ms: 86400_000 },
  { key: 'ban.dur7d', ms: 7 * 86400_000 },
  { key: 'ban.dur30d', ms: 30 * 86400_000 },
  { key: 'ban.dur365d', ms: 365 * 86400_000 },
  { key: 'ban.durForever', ms: 0 },
]

const SCOPE_LABELS: Record<BanScope, MessageKey> = {
  thread: 'ban.scopeThread',
  board: 'ban.scopeBoard',
  forum: 'ban.scopeForum',
}

type BanFields = { scope: BanScope; durationMs: number; reason: string }
const lastBanFields: Partial<Record<'manual' | 'automatic', BanFields>> = {}

export function BanModal(props: {
  scopes?: BanScope[]
  roleKinds: RoleKind[]
  txid: string | null
  busy?: boolean
  title?: string
  submitLabel?: string
  mode?: 'manual' | 'automatic'
  initial?: BanFields
  children?: JSX.Element
  onClose: () => void
  onBan: (scope: BanScope, durationMs: number, reason: string, txid: string | null) => void
}) {
  const { t } = useI18n()
  const mode = props.mode ?? 'manual'
  const initial = props.initial
  const fields = initial ?? lastBanFields[mode]
  const [scope, setScope] = createSignal<BanScope>(fields?.scope ?? 'thread')
  const initialDuration = DURATIONS.findIndex(({ ms }) => ms === fields?.durationMs)
  const [durationIdx, setDurationIdx] = createSignal(initialDuration < 0 ? 3 : initialDuration)
  const [reason, setReason] = createSignal(fields?.reason ?? '')
  const [txid, setTxid] = createSignal(props.txid ?? '')
  if (!initial) {
    onCleanup(() => {
      lastBanFields[mode] = { scope: scope(), durationMs: DURATIONS[durationIdx()].ms, reason: reason() }
    })
  }
  const scopes = () =>
    (['thread', 'board', 'forum'] as BanScope[]).filter(
      (entry) => canBan(entry, props.roleKinds) && (!props.scopes || props.scopes.includes(entry)),
    )
  const effectiveScope = () => (scopes().includes(scope()) ? scope() : (scopes()[0] ?? 'thread'))
  const normalized = () => txid().trim().replace(/^0x/i, '').toLowerCase()
  const txidValid = () => /^[0-9a-f]{64}$/.test(normalized())
  const canSubmit = () => scopes().length > 0 && (props.txid === null || txidValid())
  return (
    <Modal title={props.title ?? t('ban.title')} onClose={props.onClose}>
      {props.children}
      <Show when={props.txid !== null}>
        <div class={sectionVariants()}>
          <div class={labelVariants()}>{t('ban.txid')}</div>
          <Field class="w-full font-mono" placeholder="TXID" value={txid()} onInput={(e) => setTxid(e.currentTarget.value)} />
          <Show when={txid().trim().length > 0 && !txidValid()}>
            <p class={errorVariants()}>{t('tx.invalid')}</p>
          </Show>
        </div>
      </Show>
      <div class={sectionVariants()}>
        <div class={labelVariants()}>{t('ban.scope')}</div>
        <Field as="select" value={effectiveScope()} onInput={(e) => setScope(e.currentTarget.value as BanScope)}>
          <For each={scopes()}>{(entry) => <option value={entry}>{t(SCOPE_LABELS[entry])}</option>}</For>
        </Field>
      </div>
      <div class={sectionVariants()}>
        <div class={labelVariants()}>{t('ban.duration')}</div>
        <Field as="select" value={String(durationIdx())} onInput={(e) => setDurationIdx(Number.parseInt(e.currentTarget.value, 10))}>
          <For each={DURATIONS}>
            {(entry, index) => <option value={String(index())}>{t(entry.key)}</option>}
          </For>
        </Field>
      </div>
      <div class={sectionVariants()}>
        <div class={labelVariants()}>{t('ban.reason')}</div>
        <div class={rowVariants()}>
          <Field as="input" grow="min-w-input" value={reason()} onInput={(e) => setReason(e.currentTarget.value)} />
          <Button
            disabled={props.busy || !canSubmit()}
            onClick={() =>
              props.onBan(effectiveScope(), DURATIONS[durationIdx()].ms, reason(), props.txid === null ? null : normalized())
            }
          >
            {props.submitLabel ?? t('mod.save')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
