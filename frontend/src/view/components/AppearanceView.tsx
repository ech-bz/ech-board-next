import { cva } from 'class-variance-authority'
import { For } from 'solid-js'
import { MAX_REACTION_SIZE_OFFSET, PREVIEW_REPLY_COUNTS } from '../../model/state/preferences'
import { useForumController, useForumModel } from '../bindings/forum'
import { haptic } from '../effects/haptic'
import { useI18n, type Lang } from '../i18n'
import { Field } from './Field'

const pageVariants = cva('max-w-settings p-6')
const settingRowVariants = cva('flex items-center justify-between gap-3 border-b border-separator px-0.5 py-3 text-lg')
const toggleVariants = cva('settings-checkbox relative h-toggle w-toggle flex-none cursor-pointer appearance-none rounded-full bg-toggle-track checked:bg-toggle-on transition-colors')

export function AppearanceView() {
  const model = useForumModel()
  const controller = useForumController()
  const {
    t,
    lang,
    setLang,
    showDeleted,
    setShowDeleted,
    hideThreadsCompletely,
    setHideThreadsCompletely,
    expandFolds,
    setExpandFolds,
    appearance,
    setAppearance,
  } = useI18n()
  const themes = () => [
    { id: 'default_dark', label: t('settings.themeDefaultDark') },
    { id: 'default_light', label: t('settings.themeDefaultLight') },
    { id: 'gurochan', label: 'Gurochan' },
    { id: 'makaba_light', label: 'Makaba Light' },
    { id: 'makaba_dark', label: 'Makaba Dark' },
    { id: 'neutron', label: 'Neutron' },
    { id: 'dark_oled', label: 'Dark OLED' },
    { id: 'ejchan', label: 'Ejchan' },
  ]
  return (
    <div class={pageVariants()}>
      <label class={settingRowVariants()}>
        <span>{t('settings.showDeleted')}</span>
        <input
          ref={(el) => haptic(el)}
          type="checkbox"
          class={toggleVariants()}
          checked={showDeleted()}
          onChange={(e) => setShowDeleted(e.currentTarget.checked)}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.showHidden')}</span>
        <input
          ref={(el) => haptic(el)}
          type="checkbox"
          class={toggleVariants()}
          checked={!hideThreadsCompletely()}
          onChange={(e) => setHideThreadsCompletely(!e.currentTarget.checked)}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.previewReplies')}</span>
        <Field
          as="select"
          bordered
          select
          value={String(model.preferences.previewReplies)}
          onInput={(e) => {
            const previewReplies = PREVIEW_REPLY_COUNTS[e.currentTarget.selectedIndex]
            if (previewReplies !== undefined) controller.updatePreferences({ previewReplies })
          }}
        >
          <For each={PREVIEW_REPLY_COUNTS}>{(count) => <option value={count}>{count}</option>}</For>
        </Field>
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.reactionSize')}</span>
        <input
          type="range"
          min="0"
          max={MAX_REACTION_SIZE_OFFSET}
          step="1"
          value={model.preferences.reactionSizeOffset}
          class="settings-slider"
          onInput={(e) => controller.updatePreferences({ reactionSizeOffset: e.currentTarget.valueAsNumber })}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.expandFolds')}</span>
        <input
          ref={(el) => haptic(el)}
          type="checkbox"
          class={toggleVariants()}
          checked={expandFolds()}
          onChange={(e) => setExpandFolds(e.currentTarget.checked)}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.postOutline')}</span>
        <input
          ref={(el) => haptic(el)}
          type="checkbox"
          class={toggleVariants()}
          checked={model.preferences.postOutline}
          onChange={(e) => controller.updatePreferences({ postOutline: e.currentTarget.checked })}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.showNewYear')}</span>
        <input
          ref={(el) => haptic(el)}
          type="checkbox"
          class={toggleVariants()}
          checked={model.preferences.showNewYear}
          onChange={(e) => controller.updatePreferences({ showNewYear: e.currentTarget.checked })}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.showSnow')}</span>
        <input
          ref={(el) => haptic(el)}
          type="checkbox"
          class={toggleVariants()}
          checked={model.preferences.showSnow}
          onChange={(e) => controller.updatePreferences({ showSnow: e.currentTarget.checked })}
        />
      </label>
      <label class={settingRowVariants()}>
        <span>{t('settings.radius')}</span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={model.preferences.radius}
          aria-label={t('settings.radius')}
          class="settings-slider"
          onInput={(e) => controller.updatePreferences({ radius: e.currentTarget.valueAsNumber })}
        />
      </label>
      <div class={settingRowVariants()}>
        <span>{t('settings.theme')}</span>
        <Field as="select" bordered select value={appearance()} onInput={(e) => setAppearance(e.currentTarget.value)}>
          <For each={themes()}>{(theme) => <option value={theme.id}>{theme.label}</option>}</For>
        </Field>
      </div>
      <div class={settingRowVariants()}>
        <span>{t('settings.language')}</span>
        <Field as="select" bordered select value={lang()} onInput={(e) => setLang(e.currentTarget.value as Lang)}>
          <option value="ru">Русский</option>
          <option value="en">English</option>
        </Field>
      </div>
    </div>
  )
}
