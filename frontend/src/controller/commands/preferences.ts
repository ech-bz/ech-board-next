import { preparePostHideRule, type PostHideRuleError, type PostHideRuleInput } from '../../model/rules/postHiding'
import { forumKey } from '../../model/selectors/forum'
import type { ForumState } from '../../model/state/forum'
import { APPEARANCES, type Preferences } from '../../model/state/preferences'
import type { Commit } from '../commit'
import { savePreferences } from '../io/browser/preferences'

export function createPreferenceCommands(model: ForumState, commit: Commit) {
  const updatePreferences = (changes: Partial<Omit<Preferences, 'hiddenPosts'>>) => {
    if (changes.appearance) {
      const found = APPEARANCES.find((appearance) => appearance.id === changes.appearance)
      if (!found) return
      changes = { ...changes, theme: found.theme }
    }
    commit({ type: 'preferences.patch', value: changes })
    savePreferences(Object.fromEntries(Object.keys(changes).map((key) => [key, model.preferences[key as keyof Preferences]])))
  }
  return {
    updatePreferences,
    setThreadHidden(id: string, hidden: boolean) {
      const ids = model.preferences.hiddenThreads.filter((value) => value !== id)
      updatePreferences({ hiddenThreads: hidden ? [...ids, id] : ids })
    },
    setPostHidden(forumId: string, id: string, hidden: boolean) {
      const root = forumKey(forumId)
      const post = model.scopes[root]?.entities.posts[id]
      if (!post || post.locallyHidden === hidden) return
      const override = hidden ? true : post.hideRuleName === null ? null : false
      commit({ type: 'post.hidden.set', value: { root, id, hidden: override } })
      savePreferences({ hiddenPosts: model.preferences.hiddenPosts })
    },
    savePostHideRule(id: number | null, input: PostHideRuleInput): PostHideRuleError | null {
      const rules = model.preferences.postHideRules
      const nextId = id ?? rules.reduce((highest, rule) => Math.max(highest, rule.id), 0) + 1
      const result = preparePostHideRule(nextId, input)
      if ('error' in result) return result.error
      updatePreferences({ postHideRules: id === null ? [...rules, result.rule] : rules.map((rule) => rule.id === id ? result.rule : rule) })
      return null
    },
    removePostHideRule(id: number) {
      updatePreferences({ postHideRules: model.preferences.postHideRules.filter((rule) => rule.id !== id) })
    },
  }
}
