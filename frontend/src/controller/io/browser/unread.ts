import type { ThreadReadPosition } from '../../../model/state/unread'

const KEY = 'ech-board/thread-read-position'

export function loadThreadReadPosition(): ThreadReadPosition | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<ThreadReadPosition> | null
    if (typeof value?.forumId === 'string' && typeof value.threadId === 'string'
      && typeof value.postNumber === 'number' && Number.isSafeInteger(value.postNumber) && value.postNumber >= 0) {
      return { forumId: value.forumId, threadId: value.threadId, postNumber: value.postNumber }
    }
  } catch { }
  return null
}

export function saveThreadReadPosition(position: ThreadReadPosition) {
  try { sessionStorage.setItem(KEY, JSON.stringify(position)) } catch { }
}
