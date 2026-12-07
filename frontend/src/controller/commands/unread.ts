import { onCleanup, untrack } from 'solid-js'
import { observeUnread } from '../../model/rules/unread'
import { currentScope } from '../../model/selectors/forum'
import type { ForumQueries } from '../../model/selectors/queries'
import type { ForumState } from '../../model/state/forum'
import { emptyUnread, type UnreadObservation } from '../../model/state/unread'
import type { Commit } from '../commit'
import { saveThreadReadPosition } from '../io/browser/unread'

export function createUnreadCommands(model: ForumState, read: ForumQueries, commit: Commit) {
  let hideTimer: ReturnType<typeof setTimeout> | null = null
  const cancelTimer = () => {
    if (hideTimer !== null) clearTimeout(hideTimer)
    hideTimer = null
  }
  onCleanup(cancelTimer)
  return {
    beginUnread(reloadSequence: number) {
      cancelTimer()
      commit({ type: 'unread.set', value: emptyUnread(reloadSequence, model.unread.position) })
    },
    observeUnread(observation: UnreadObservation, source: 'posts' | 'viewport') {
      untrack(() => {
        const { forumId, threadId } = model.page
        const scope = currentScope(model)
        if (!forumId || !threadId || !scope) return
        const ids = read.postsOf(model.preferences.showDeleted)
        if (ids.length !== observation.total) return
        const previous = model.unread.position
        const result = observeUnread(model.unread, observation, source, { forumId, threadId }, ids, scope.entities.posts)
        const position = result.state.position
        commit({ type: 'unread.set', value: result.state })
        if (position && position !== previous) saveThreadReadPosition(position)
        if (result.marker === 'cancel') cancelTimer()
        if (result.marker === 'hide' && hideTimer === null) {
          hideTimer = setTimeout(() => {
            hideTimer = null
            commit({ type: 'unread.set', value: { ...model.unread, markerIndex: null } })
          }, 2000)
        }
      })
    },
    endUnread() {
      cancelTimer()
      commit({ type: 'unread.set', value: emptyUnread(0, model.unread.position) })
    },
  }
}
