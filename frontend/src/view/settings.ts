import { InfoIcon } from './icons/InfoIcon'
import { PaletteIcon } from './icons/PaletteIcon'
import { SearchIcon } from './icons/SearchIcon'
import { UserIcon } from './icons/UserIcon'
import type { MessageKey } from './i18n/ru'
import type { SettingKey } from './route'

export const settingIcons = { Profile: UserIcon, Appearance: PaletteIcon, 'Post hiding': SearchIcon, About: InfoIcon } satisfies Record<SettingKey, typeof UserIcon>

const labels: Record<SettingKey, MessageKey> = {
  Profile: 'ui.profile',
  Appearance: 'ui.appearance',
  'Post hiding': 'ui.postHiding',
  About: 'ui.about',
}

export function settingLabel(name: SettingKey, t: (key: MessageKey) => string): string {
  return t(labels[name])
}
