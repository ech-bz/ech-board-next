import { createEffect, createMemo, onCleanup, untrack, type Accessor } from 'solid-js'
import { unreadCount, type UnreadObservation } from '../../model/state/unread'
import { useForumController, useForumModel, useForumQueries } from '../bindings/forum'
import type { ViewportObservation } from './threadScroll'

export function createThreadUnread(
  total: Accessor<number>,
  reloadSeq: Accessor<number>,
  viewport: Accessor<ViewportObservation>,
  lastReadPost: (readCount: number) => string | null,
  active: Accessor<boolean>,
) {
  const model = useForumModel()
  const read = useForumQueries()
  const controller = useForumController()
  const observed = createMemo((): UnreadObservation => {
    const { y, edge, visible, total, reloadSequence } = viewport()
    const atBottom = y >= edge - 1
    const readCount = untrack(() => model.unread.readCount)
    const lastReadId = visible && !atBottom && readCount < total ? untrack(() => lastReadPost(readCount)) : null
    return { total, reloadSequence, visible, atBottom, lastReadId }
  }, undefined, {
    equals: (a, b) => a.total === b.total && a.reloadSequence === b.reloadSequence
      && a.visible === b.visible && a.atBottom === b.atBottom && a.lastReadId === b.lastReadId,
  })
  const markerIndex = createMemo<number | null>((previous) => active() ? model.unread.markerIndex : previous, null)
  createEffect(() => {
    if (!active()) return
    controller.beginUnread(untrack(reloadSeq))
    onCleanup(controller.endUnread)
  })
  createEffect(() => {
    if (!active()) return
    const count = total()
    const reloadSequence = reloadSeq()
    read.threadPosts()?.revision
    untrack(() => controller.observeUnread({ total: count, reloadSequence, visible: document.visibilityState === 'visible', atBottom: false, lastReadId: null }, 'posts'))
  })
  createEffect(() => {
    if (!active()) return
    const observation = observed()
    untrack(() => {
      if (observation.total !== total() || observation.reloadSequence !== reloadSeq()) return
      controller.observeUnread({ ...observation, visible: observation.visible && document.visibilityState === 'visible' }, 'viewport')
    })
  })
  return { markerIndex, unreadCount: () => active() ? unreadCount(model.unread) : 0 }
}
