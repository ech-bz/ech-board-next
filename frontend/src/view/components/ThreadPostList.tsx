import { createRoot, getOwner, onCleanup, onMount, type JSX } from 'solid-js'
import { insert } from 'solid-js/web'
import { createVList, type PluginContext, type VList } from 'vlist'

type ThreadItem = { id: string; height: number }
type ThreadListContext = PluginContext<ThreadItem>

export interface ThreadPostListHandle {
  list: VList<ThreadItem>
  dom: ThreadListContext['dom']
  sizes: ThreadListContext['sizes']
}

export function ThreadPostList(props: {
  column: HTMLElement
  label: () => string
  active: boolean
  ready: (handle: ThreadPostListHandle) => void
  observe: (element: HTMLElement) => void
  children: (id: string) => JSX.Element
}) {
  const host = document.createElement('div')
  host.className = 'thread-list-host'
  const owner = getOwner()
  const mounted = new Map<string, { row: HTMLElement; dispose: () => void }>()
  const render = ({ id }: ThreadItem) => {
    const existing = mounted.get(id)
    if (existing) return existing.row
    return createRoot(dispose => {
      const row = document.createElement('div')
      row.className = 'flow-root'
      props.observe(row)
      insert(row, () => props.children(id))
      mounted.set(id, { row, dispose })
      return row
    }, owner)
  }
  onMount(() => {
    const column = props.column
    let context!: ThreadListContext
    const list = createVList<ThreadItem>({
      container: host,
      classPrefix: 'thread-vlist',
      item: { height: index => context?.items.at(index)?.height ?? 0, template: render },
      overscan: 24,
      scroll: { mode: 'native', scrollbar: 'native', wheel: false },
      ariaLabel: props.label(),
    }, [{
      name: 'thread-cards',
      setup(ctx) {
        context = ctx
        const { dom } = ctx
        dom.viewport.dataset.threadScroll = ''
        dom.viewport.tabIndex = 0
        dom.viewport.append(column)
        column.querySelector('[data-thread-posts]')!.append(dom.content)
      },
      hooks: {
        onCalculate(state) {
          const batchSize = 8
          const { startIndex, visibleCount, totalItems } = state
          const endIndex = startIndex + visibleCount
          const start = Math.ceil(startIndex / batchSize) * batchSize
          const end = endIndex === totalItems ? endIndex : Math.floor(endIndex / batchSize) * batchSize
          if (end <= start) return
          state.visibleIndices.copyWithin(0, start - startIndex, end - startIndex)
          state.visibleOffsets.copyWithin(0, start - startIndex, end - startIndex)
          state.visibleSizes.copyWithin(0, start - startIndex, end - startIndex)
          state.startIndex = start
          state.visibleCount = end - start
        },
        onCommit() {
          if (!props.active) return
          for (const [id, card] of mounted) {
            if (column.contains(card.row)) continue
            card.dispose()
            mounted.delete(id)
          }
        },
      },
    }])
    props.ready({ list, dom: context.dom, sizes: context.sizes })
    onCleanup(() => {
      list.destroy()
      for (const card of mounted.values()) card.dispose()
      mounted.clear()
    })
  })
  return host
}
