import { createEffect, createMemo, onCleanup, untrack, type Accessor } from 'solid-js'
import { unreadCount } from '../../model/state/unread'
import { useForumController, useForumModel } from '../bindings/forum'
import type { ViewportObservation } from './threadScroll'

export function createThreadUnread(total: Accessor<number>, reloadSeq: Accessor<number>, viewport: Accessor<ViewportObservation>) {
  const model = useForumModel()
  const controller = useForumController()
  const atBottom = createMemo(() => {
    const { y, edge } = viewport()
    return y >= edge - 0.5
  })
  const visible = createMemo(() => viewport().visible)
  const observe = (source: 'posts' | 'viewport') => {
    const count = total()
    const reloadSequence = reloadSeq()
    controller.observeUnread({ total: count, reloadSequence, visible: document.visibilityState === 'visible', atBottom: atBottom() }, source)
  }
  controller.beginUnread(reloadSeq())
  createEffect(() => {
    total()
    reloadSeq()
    untrack(() => observe('posts'))
  })
  createEffect(() => {
    atBottom()
    visible()
    untrack(() => observe('viewport'))
  })
  onCleanup(controller.endUnread)
  return { markerIndex: () => model.unread.markerIndex, unreadCount: () => unreadCount(model.unread) }
}
