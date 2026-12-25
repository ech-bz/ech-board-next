import { postHideRuleInput, preparePostHideRule, type PostHideRule, type PostHideRuleInput } from '../../../model/rules/postHiding'
import { cleanHex } from '../../../model/content/hex'
import { APPEARANCES, initialPreferences, MAX_REACTION_SIZE_OFFSET, PREVIEW_REPLY_COUNTS, type Preferences } from '../../../model/state/preferences'

const keys: Record<keyof Preferences, string> = {
  lang: 'ech-board-lang', theme: 'ech-board-theme', appearance: 'ech-board-appearance',
  radius: 'ech-board-radius',
  showDeleted: 'ech-board-show-deleted', hideThreadsCompletely: 'ech-board-hide-threads', expandFolds: 'ech-board-expand-folds',
  previewReplies: 'ech-board-preview-replies',
  reactionSizeOffset: 'ech-board-reaction-size-offset',
  showSnow: 'ech-board-show-snow', showNewYear: 'ech-board-show-new-year',
  postOutline: 'ech-board-post-outline',
  muted: 'ech-board-video-muted', volume: 'ech-board-video-volume', hiddenThreads: 'ech-board-hidden-threads',
  audioMuted: 'ech-board-audio-muted', audioVolume: 'ech-board-audio-volume',
  showGalleryThumbnails: 'ech-board-gallery-thumbnails',
  hiddenPosts: 'ech-board-hidden-posts',
  postHideRules: 'ech-board-post-hide-rules',
  tripcodes: 'ech-board-tripcodes',
}

function read(key: keyof Preferences): string | null {
  try { return localStorage.getItem(keys[key]) } catch { return null }
}

function loadPostHideRules(): PostHideRule[] {
  const rules = new Map<number, PostHideRule>()
  try {
    const stored: unknown = JSON.parse(read('postHideRules') ?? '[]')
    if (!Array.isArray(stored)) return []
    for (const item of stored) {
      if (!item || typeof item !== 'object') continue
      const { id, title, name, tripcode, ai, art, text } = item as Partial<PostHideRuleInput> & { id?: number }
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || rules.has(id)) continue
      if (typeof title !== 'string' || typeof name !== 'string' || typeof tripcode !== 'string' || typeof text !== 'string'
        || typeof ai !== 'boolean' || typeof art !== 'boolean') continue
      const result = preparePostHideRule(id, { title, name, tripcode, ai, art, text })
      if ('rule' in result) rules.set(id, result.rule)
    }
  } catch { }
  return [...rules.values()]
}

export function loadPreferences(): Preferences {
  const preferences = initialPreferences()
  preferences.lang = read('lang') === 'en' ? 'en' : 'ru'
  const savedAppearance = read('appearance')
  const appearance = APPEARANCES.find((item) => item.id === savedAppearance)
  preferences.appearance = appearance?.id ?? preferences.appearance
  preferences.theme = appearance?.theme ?? (read('theme') === 'light' ? 'light' : 'dark')
  for (const key of ['showDeleted', 'hideThreadsCompletely', 'expandFolds', 'showSnow', 'showNewYear', 'postOutline', 'muted', 'audioMuted', 'showGalleryThumbnails'] as const) {
    const value = read(key)
    if (value === 'true' || value === 'false') preferences[key] = value === 'true'
  }
  for (const key of ['volume', 'audioVolume', 'radius'] as const) {
    const value = read(key)
    if (value !== null && Number.isFinite(Number(value))) preferences[key] = Math.max(0, Math.min(1, Number(value)))
  }
  const savedPreviewReplies = read('previewReplies')
  const previewReplies = PREVIEW_REPLY_COUNTS.find((count) => String(count) === savedPreviewReplies)
  if (previewReplies !== undefined) preferences.previewReplies = previewReplies
  const reactionSizeOffset = Number(read('reactionSizeOffset'))
  if (Number.isInteger(reactionSizeOffset) && reactionSizeOffset >= 0 && reactionSizeOffset <= MAX_REACTION_SIZE_OFFSET) {
    preferences.reactionSizeOffset = reactionSizeOffset
  }
  try {
    const hidden: unknown = JSON.parse(read('hiddenThreads') ?? '[]')
    if (Array.isArray(hidden)) preferences.hiddenThreads = hidden.filter((value): value is string => typeof value === 'string').map(cleanHex)
  } catch { }
  try {
    const hidden: unknown = JSON.parse(read('hiddenPosts') ?? '{}')
    if (hidden && typeof hidden === 'object' && !Array.isArray(hidden)) {
      preferences.hiddenPosts = Object.fromEntries(Object.entries(hidden).flatMap(([root, posts]) =>
        posts && typeof posts === 'object' && !Array.isArray(posts)
          ? [[cleanHex(root), Object.fromEntries(Object.entries(posts).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean').map(([id, value]) => [cleanHex(id), value]))]]
          : [],
      ))
    }
  } catch { }
  try {
    const tripcodes: unknown = JSON.parse(read('tripcodes') ?? '[]')
    if (Array.isArray(tripcodes)) preferences.tripcodes = tripcodes.filter((value): value is string => typeof value === 'string')
  } catch { }
  preferences.postHideRules = loadPostHideRules()
  return preferences
}

export function savePreferences(changes: Partial<Preferences>): void {
  for (const key of Object.keys(changes) as (keyof Preferences)[]) {
    const value = key === 'postHideRules' ? changes.postHideRules?.map((rule) => ({ id: rule.id, ...postHideRuleInput(rule) })) : changes[key]
    try { localStorage.setItem(keys[key], typeof value === 'object' ? JSON.stringify(value) : String(value)) } catch { }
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
