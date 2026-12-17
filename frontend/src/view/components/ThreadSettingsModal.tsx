import { cva } from 'class-variance-authority'
import { createEffect, createSignal, For, Show } from 'solid-js'
import { parseEsid } from '../../model/rules/identity'
import { useI18n } from '../i18n'
import { Button } from './Button'
import { Field } from './Field'
import { Modal } from './Modal'

const sectionVariants = cva('mb-4')
const labelVariants = cva('mb-2 font-bold')
const valueVariants = cva('whitespace-pre-wrap break-words text-md text-secondary')
const rowVariants = cva('flex flex-wrap items-center gap-2')
const listVariants = cva('mt-2.5 flex flex-col gap-1.5')
const listItemVariants = cva('flex items-center gap-2 rounded-adj-md bg-panel2 px-2.5 py-1.5 font-mono text-sm text-secondary')
const listAddressVariants = cva('min-w-0 flex-1 break-all')
const listRemoveVariants = cva('flex-none cursor-pointer whitespace-nowrap border-0 bg-transparent text-fg')
const toggleLabelVariants = cva('flex items-center gap-2 text-lg')

export interface ThreadSettingsActions {
  busy: boolean
  setTopic: (threadId: string, value: string) => Promise<void>
  setMinPosts: (threadId: string, value: number) => Promise<void>
  setAllowArt: (threadId: string, value: boolean) => Promise<void>
  setAllowAi: (threadId: string, value: boolean) => Promise<void>
  setAllowAgi: (threadId: string, value: boolean) => Promise<void>
  close: (threadId: string) => Promise<void>
  open: (threadId: string) => Promise<void>
  delete: (threadId: string) => Promise<void>
  restore: (threadId: string) => Promise<void>
  closeDelete: (threadId: string) => Promise<void>
  togglePin: (threadId: string) => Promise<void>
  addModerator: (threadId: string, target: string) => Promise<void>
  removeModerator: (threadId: string, target: string) => Promise<void>
  setAdmin: (threadId: string, target: string | null) => Promise<void>
}

export function ThreadSettingsModal(props: {
  threadId: string
  topic: string
  minPosts: number
  allowArt: boolean
  allowAi: boolean
  allowAgi: boolean
  closed: boolean
  deleted: boolean
  pinned: boolean
  admin: string | null
  moderators: string[]
  canEdit: boolean
  canPin: boolean
  canAdmin: boolean
  mod: ThreadSettingsActions
  onClose: () => void
}) {
  const { t } = useI18n()
  const [topic, setTopic] = createSignal('')
  const [minPosts, setMinPosts] = createSignal('')
  const [newMod, setNewMod] = createSignal('')
  const [newAdmin, setNewAdmin] = createSignal('')

  createEffect(() => {
    setTopic(props.topic)
    setMinPosts(String(props.minPosts))
    setNewMod('')
    setNewAdmin('')
  })

  const parsedMinPosts = () => Number.parseInt(minPosts(), 10)
  const validMinPosts = () => !Number.isNaN(parsedMinPosts()) && parsedMinPosts() >= 0

  const addModerator = () => {
    const target = parseEsid(newMod())
    if (!target) return
    void props.mod.addModerator(props.threadId, target)
    setNewMod('')
  }

  const setAdmin = () => {
    const target = parseEsid(newAdmin())
    if (!target) return
    void props.mod.setAdmin(props.threadId, target)
    setNewAdmin('')
  }

  return (
    <Modal title={t('mod.manageThread')} onClose={props.onClose}>
      <div class={sectionVariants()}>
        <div class={labelVariants()}>{t('settings.thread.topic')}</div>
        <Show when={props.canEdit} fallback={<p class={valueVariants()}>{props.topic || '—'}</p>}>
          <div class={rowVariants()}>
            <Field as="input" grow="min-w-input" aria-label={t('settings.thread.topic')} value={topic()} onInput={(e) => setTopic(e.currentTarget.value)} />
            <Button disabled={props.mod.busy} onClick={() => void props.mod.setTopic(props.threadId, topic().trim())}>
              {t('mod.save')}
            </Button>
          </div>
        </Show>
      </div>

      <div class={sectionVariants()}>
        <div class={labelVariants()}>{t('settings.thread.minPosts')}</div>
        <Show when={props.canEdit} fallback={<p class={valueVariants()}>{props.minPosts}</p>}>
          <div class={rowVariants()}>
            <Field as="input" type="number" min="0" grow="min-w-input" aria-label={t('settings.thread.minPosts')} value={minPosts()} onInput={(e) => setMinPosts(e.currentTarget.value)} />
            <Button disabled={props.mod.busy || !validMinPosts()} onClick={() => void props.mod.setMinPosts(props.threadId, parsedMinPosts())}>
              {t('mod.save')}
            </Button>
          </div>
        </Show>
      </div>

      <div class={sectionVariants()}>
        <label class={toggleLabelVariants()}>
          <input
            type="checkbox"
            checked={props.allowArt}
            disabled={!props.canEdit || props.mod.busy}
            onChange={(e) => void props.mod.setAllowArt(props.threadId, e.currentTarget.checked)}
          />
          <span>{t('settings.thread.allowArt')}</span>
        </label>
      </div>

      <div class={sectionVariants()}>
        <label class={toggleLabelVariants()}>
          <input
            type="checkbox"
            checked={props.allowAi}
            disabled={!props.canEdit || props.mod.busy}
            onChange={(e) => void props.mod.setAllowAi(props.threadId, e.currentTarget.checked)}
          />
          <span>{t('settings.thread.allowAi')}</span>
        </label>
      </div>

      <div class={sectionVariants()}>
        <label class={toggleLabelVariants()}>
          <input
            type="checkbox"
            checked={props.allowAgi}
            disabled={!props.canEdit || props.mod.busy}
            onChange={(e) => void props.mod.setAllowAgi(props.threadId, e.currentTarget.checked)}
          />
          <span>{t('settings.thread.allowAgi')}</span>
        </label>
      </div>

      <div class={sectionVariants()}>
        <div class={labelVariants()}>{t('settings.thread.state')}</div>
        <p class={valueVariants()}>
          {t(props.deleted ? 'post.deleted' : props.closed ? 'settings.thread.closed' : 'settings.thread.open')}
          <Show when={props.pinned}>{` · ${t('settings.thread.pinned')}`}</Show>
        </p>
        <div class={rowVariants()}>
          <Show when={props.canEdit}>
            <Show when={!props.deleted}>
              <Button disabled={props.mod.busy} onClick={() => void (props.closed ? props.mod.open(props.threadId) : props.mod.close(props.threadId))}>
                {t(props.closed ? 'mod.open' : 'mod.close')}
              </Button>
            </Show>
            <Show
              when={props.deleted}
              fallback={
                <>
                  <Button
                    disabled={props.mod.busy}
                    onClick={async () => {
                      await props.mod.delete(props.threadId)
                      props.onClose()
                    }}
                  >
                    {t('mod.deleteThread')}
                  </Button>
                  <Button
                    disabled={props.mod.busy}
                    onClick={async () => {
                      await props.mod.closeDelete(props.threadId)
                      props.onClose()
                    }}
                  >
                    {t('mod.closeDelete')}
                  </Button>
                </>
              }
            >
              <Button
                disabled={props.mod.busy}
                onClick={async () => {
                  await props.mod.restore(props.threadId)
                  props.onClose()
                }}
              >
                {t('mod.restoreThread')}
              </Button>
            </Show>
          </Show>
          <Show when={props.canPin && !props.deleted}>
            <Button disabled={props.mod.busy} onClick={() => void props.mod.togglePin(props.threadId)}>
              {props.pinned ? t('mod.unpin') : t('mod.pin')}
            </Button>
          </Show>
        </div>
      </div>

      <Show when={props.canAdmin || props.moderators.length > 0}>
        <div class={sectionVariants()}>
          <div class={labelVariants()}>{t('settings.thread.moderators')}</div>
          <Show when={props.canAdmin}>
            <div class={rowVariants()}>
              <Field
                as="input"
                grow="min-w-input"
                value={newMod()}
                placeholder={t('settings.addrPlaceholder')}
                onInput={(e) => setNewMod(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addModerator()
                }}
              />
              <Button disabled={props.mod.busy || !parseEsid(newMod())} onClick={addModerator}>
                {t('settings.add')}
              </Button>
            </div>
          </Show>
          <div class={listVariants()}>
            <For each={props.moderators}>
              {(moderator) => (
                <div class={listItemVariants()}>
                  <span class={listAddressVariants()}>{moderator}</span>
                  <Show when={props.canAdmin}>
                    <button type="button" class={listRemoveVariants()} disabled={props.mod.busy} onClick={() => void props.mod.removeModerator(props.threadId, moderator)}>
                      {t('settings.remove')}
                    </button>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>

      <Show when={props.canAdmin || props.admin}>
        <div class={sectionVariants()}>
          <div class={labelVariants()}>{t('settings.thread.admin')}</div>
          <Show when={props.canAdmin}>
            <div class={rowVariants()}>
              <Field
                as="input"
                grow="min-w-input"
                value={newAdmin()}
                placeholder={t('settings.addrPlaceholder')}
                onInput={(e) => setNewAdmin(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setAdmin()
                }}
              />
              <Button disabled={props.mod.busy || !parseEsid(newAdmin())} onClick={setAdmin}>
                {t('mod.save')}
              </Button>
            </div>
          </Show>
          <Show when={props.admin}>
            {(admin) => (
              <div class={listVariants()}>
                <div class={listItemVariants()}>
                  <span class={listAddressVariants()}>{admin()}</span>
                  <Show when={props.canAdmin}>
                    <button type="button" class={listRemoveVariants()} disabled={props.mod.busy} onClick={() => void props.mod.setAdmin(props.threadId, null)}>
                      {t('settings.remove')}
                    </button>
                  </Show>
                </div>
              </div>
            )}
          </Show>
        </div>
      </Show>
    </Modal>
  )
}
