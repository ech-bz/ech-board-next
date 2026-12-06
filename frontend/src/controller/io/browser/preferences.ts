import { APPEARANCES, initialPreferences, type Preferences } from '../../../model/state/preferences'

const keys: Record<keyof Preferences, string> = {
  lang: 'ech-board-lang', theme: 'ech-board-theme', appearance: 'ech-board-appearance',
  showDeleted: 'ech-board-show-deleted', hideThreadsCompletely: 'ech-board-hide-threads', expandFolds: 'ech-board-expand-folds',
  muted: 'ech-board-video-muted', volume: 'ech-board-video-volume', hiddenThreads: 'ech-board-hidden-threads',
  hiddenPosts: 'ech-board-hidden-posts',
  tripcodes: 'ech-board-tripcodes',
}

function read(key: keyof Preferences): string | null {
  try { return localStorage.getItem(keys[key]) } catch { return null }
}

export function loadPreferences(): Preferences {
  const preferences = initialPreferences()
  preferences.lang = read('lang') === 'en' ? 'en' : 'ru'
  const savedAppearance = read('appearance')
  const appearance = APPEARANCES.find((item) => item.id === savedAppearance)
  preferences.appearance = appearance?.id ?? preferences.appearance
  preferences.theme = appearance?.theme ?? (read('theme') === 'light' ? 'light' : 'dark')
  for (const key of ['showDeleted', 'hideThreadsCompletely', 'expandFolds', 'muted'] as const) {
    const value = read(key)
    if (value === 'true' || value === 'false') preferences[key] = value === 'true'
  }
  const volume = read('volume')
  if (volume !== null && Number.isFinite(Number(volume))) preferences.volume = Math.max(0, Math.min(1, Number(volume)))
  try {
    const hidden: unknown = JSON.parse(read('hiddenThreads') ?? '[]')
    if (Array.isArray(hidden)) preferences.hiddenThreads = hidden.filter((value): value is string => typeof value === 'string')
  } catch { }
  try {
    const hidden: unknown = JSON.parse(read('hiddenPosts') ?? '{}')
    if (hidden && typeof hidden === 'object' && !Array.isArray(hidden)) {
      preferences.hiddenPosts = Object.fromEntries(Object.entries(hidden).flatMap(([root, posts]) =>
        posts && typeof posts === 'object' && !Array.isArray(posts)
          ? [[root, Object.fromEntries(Object.entries(posts).filter((entry): entry is [string, true] => entry[1] === true))]]
          : [],
      ))
    }
  } catch { }
  try {
    const tripcodes: unknown = JSON.parse(read('tripcodes') ?? '[]')
    if (Array.isArray(tripcodes)) preferences.tripcodes = tripcodes.filter((value): value is string => typeof value === 'string')
  } catch { }
  return preferences
}

export function savePreferences(changes: Partial<Preferences>): void {
  for (const key of Object.keys(changes) as (keyof Preferences)[]) {
    const value = key === 'hiddenThreads' || key === 'hiddenPosts' || key === 'tripcodes' ? JSON.stringify(changes[key]) : String(changes[key])
    try { localStorage.setItem(keys[key], value) } catch { }
  }
}

export function loadSidebarCollapsed(): boolean {
  try { return localStorage.getItem('nav-collapsed') === '1' } catch { return false }
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  try { localStorage.setItem('nav-collapsed', collapsed ? '1' : '0') } catch { }
}

export function loadCollapsedForums(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem('nav-collapsed-forums') ?? '[]')
    return Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string') : []
  } catch { return [] }
}

export function saveCollapsedForums(forumIds: readonly string[]): void {
  try { localStorage.setItem('nav-collapsed-forums', JSON.stringify(forumIds)) } catch { }
}
