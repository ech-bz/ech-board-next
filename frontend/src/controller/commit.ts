import { batch, untrack } from 'solid-js'
import { createStore } from 'solid-js/store'
import { heldForumRoots } from '../model/rules/scopes'
import { initialForumState } from '../model/state/forum'
import { applyLocalOperation } from './state/apply'
import { createEntityUpdates } from './state/entities'
import { createEntityLifecycle } from './state/lifecycle'
import type { Commit } from './state/operations'
import { createPostRetention } from './state/retention'
import { createThreadPostUpdates } from './state/threadPosts'

export type { Commit, Operation } from './state/operations'

export function createModel() {
  const [model, write] = createStore(initialForumState())
  const lifecycle = createEntityLifecycle()
  const retention = createPostRetention(model, write)
  const threadPosts = createThreadPostUpdates(model, write)
  const entities = createEntityUpdates(model, write, lifecycle, retention, threadPosts)
  const commit: Commit = (...operations) => untrack(() => batch(() => {
    let release = false
    let collectScopes = false
    for (const operation of operations) {
      if (operation.type === 'entities.ingest') entities.apply(operation.value)
      else if (operation.type === 'entities.reset') entities.reset()
      else {
        const hideCompletely = model.preferences.hideThreadsCompletely
        applyLocalOperation(model, write, operation)
        const rulesChanged = operation.type === 'preferences.patch' && operation.value.postHideRules !== undefined
        const forumLinksChanged = operation.type === 'navigation.patch' && operation.value.forums !== undefined
          && model.preferences.postHideRules.some((rule) => rule.pattern !== null)
        if (operation.type === 'post.hidden.set') {
          const { root, id } = operation.value
          threadPosts.refresh(root, [id])
        } else if (rulesChanged || forumLinksChanged || hideCompletely !== model.preferences.hideThreadsCompletely) {
          const checkAll = rulesChanged || model.preferences.postHideRules.length > 0
          for (const [root, scope] of Object.entries(model.scopes)) {
            const posts = checkAll ? scope.entities.posts : model.preferences.hiddenPosts[root] ?? {}
            threadPosts.refresh(root, Object.keys(posts))
          }
        }
      }
      if (['page.patch', 'navigation.patch', 'draft.patch', 'gallery.set', 'audio.set', 'preview.release'].includes(operation.type)) collectScopes = true
      if (operation.type === 'preview.release' || operation.type === 'gallery.set' && operation.value === null || operation.type === 'audio.set' || operation.type === 'transactionFeed.set' && operation.value.tab === 'posts') release = true
    }
    if (release) retention.release(entities.remove)
    if (collectScopes) {
      const held = heldForumRoots(model)
      for (const root of Object.keys(model.scopes)) if (!held.has(root)) entities.removeScope(root)
    }
  }))
  return { model, commit }
}
