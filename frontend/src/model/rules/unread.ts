import type { Post } from '../entities/post'
import type { ThreadReadPosition, UnreadObservation, UnreadState } from '../state/unread'

function readCount(ids: readonly string[], posts: Record<string, Post>, position: ThreadReadPosition | null) {
  if (!position) return 0
  let start = 0
  let end = ids.length
  while (start < end) {
    const middle = Math.floor((start + end) / 2)
    if (posts[ids[middle]].number <= position.postNumber) start = middle + 1
    else end = middle
  }
  return start
}

export function observeUnread(
  previous: UnreadState,
  observation: UnreadObservation,
  source: 'posts' | 'viewport',
  thread: Omit<ThreadReadPosition, 'postNumber'>,
  ids: readonly string[],
  posts: Record<string, Post>,
): { state: UnreadState; marker: 'hide' | 'keep' | 'cancel' } {
  const { total, reloadSequence, visible, atBottom } = observation
  const saved = previous.position
  const position = saved?.forumId === thread.forumId && saved.threadId === thread.threadId ? saved : null
  const state = { ...previous, position, total, reloadSequence, readCount: readCount(ids, posts, position) }
  const initial = source === 'posts' && total > 0 && !position
  const reachedBottom = source === 'viewport' && visible && atBottom
  if (source === 'viewport' && visible) state.atBottom = atBottom
  if (initial || reachedBottom) {
    const last = posts[ids[total - 1]]
    if (last && last.number > (state.position?.postNumber ?? -1)) state.position = { ...thread, postNumber: last.number }
    state.readCount = total
    return { state, marker: reachedBottom ? 'hide' : 'keep' }
  }
  const wasFollowing = previous.total > 0 && previous.atBottom && visible && reloadSequence === previous.reloadSequence
  if (source === 'posts' && state.readCount < total && (!wasFollowing || state.markerIndex !== null)) {
    return { state: { ...state, markerIndex: state.readCount }, marker: 'cancel' }
  }
  return { state, marker: 'keep' }
}
