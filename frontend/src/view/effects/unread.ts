import { createEffect, createMemo, onCleanup, untrack, type Accessor } from 'solid-js'
import { unreadCount, type UnreadObservation } from '../../model/state/unread'
import { useForumController, useForumModel, useForumQueries } from '../bindings/forum'
import type { ViewportObservation } from './threadScroll'

export function createThreadUnread(total: Accessor<number>, reloadSeq: Accessor<number>, viewport: Accessor<ViewportObservation>) {
  const model = useForumModel()
  const read = useForumQueries()
  const controller = useForumController()
  const observed = createMemo((): UnreadObservation => {
    const { y, edge, visible, total, reloadSequence } = viewport()
    return { total, reloadSequence, visible, atBottom: y >= edge - 1 }
  }, undefined, {
    equals: (a, b) => a.total === b.total && a.reloadSequence === b.reloadSequence
      && a.visible === b.visible && a.atBottom === b.atBottom,
  })
  controller.beginUnread(reloadSeq())
  createEffect(() => {
    const count = total()
    const reloadSequence = reloadSeq()
    read.threadPosts()?.revision
    untrack(() => controller.observeUnread({ total: count, reloadSequence, visible: document.visibilityState === 'visible', atBottom: false }, 'posts'))
  })
  createEffect(() => {
    const observation = observed()
    untrack(() => {
      if (observation.total !== total() || observation.reloadSequence !== reloadSeq()) return
      controller.observeUnread({ ...observation, visible: observation.visible && document.visibilityState === 'visible' }, 'viewport')
    })
  })
  onCleanup(controller.endUnread)
  return { markerIndex: () => model.unread.markerIndex, unreadCount: () => unreadCount(model.unread) }
}
