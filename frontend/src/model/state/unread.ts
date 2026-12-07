export interface ThreadReadPosition {
  forumId: string
  threadId: string
  postNumber: number
}

export interface UnreadState {
  position: ThreadReadPosition | null
  total: number
  readCount: number
  markerIndex: number | null
  atBottom: boolean
  reloadSequence: number
}

export interface UnreadObservation {
  total: number
  reloadSequence: number
  visible: boolean
  atBottom: boolean
  lastReadId: string | null
}

export function emptyUnread(reloadSequence = 0, position: ThreadReadPosition | null = null): UnreadState {
  return { position, total: 0, readCount: 0, markerIndex: null, atBottom: false, reloadSequence }
}

export function unreadCount(state: UnreadState): number {
  return Math.max(0, state.total - state.readCount)
}
