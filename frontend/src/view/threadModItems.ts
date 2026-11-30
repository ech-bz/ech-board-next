import type { MenuItem } from './components/Menu/DropdownMenu';
import type { EntityActions } from './entityActions';
import type { MessageKey } from './i18n/ru';

export function threadModItems(
  t: (key: MessageKey) => string,
  ea: EntityActions,
  u: { threadId: string },
): MenuItem[] {
  if (!ea.canThreadManage(u.threadId)) return []
  return [{ label: t('mod.manageThread'), onClick: () => ea.openThreadSettings(u.threadId) }]
}
