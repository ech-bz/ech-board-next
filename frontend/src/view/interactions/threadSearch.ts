import { batch, createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from 'solid-js'
import type { ThreadSearchMatch } from '../../model/selectors/queries'
import { useForumModel, useForumQueries } from '../bindings/forum'
import { firstVisibleThreadPost, threadSearchOffsetsAbove } from '../effects/scroll'
import { useI18n } from '../i18n'

export function createThreadSearch(jump: (postId: string) => void, scroller: Accessor<HTMLElement | undefined>, expanded: (id: string) => boolean, active: Accessor<boolean>) {
  const read = useForumQueries()
  const model = useForumModel()
  const { postTextLocale } = useI18n()
  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal('')
  const [selected, setSelected] = createSignal<ThreadSearchMatch>()
  const { textOf, matches } = read.searchThread(query, postTextLocale, expanded, open)
  const byPost = createMemo(() => {
    const grouped = new Map<string, ThreadSearchMatch[]>()
    for (const match of matches()) {
      const current = grouped.get(match.postId)
      if (current) current.push(match)
      else grouped.set(match.postId, [match])
    }
    return grouped
  })
  const index = createMemo(() => {
    const results = matches()
    const current = selected()
    return current
      ? results.findIndex((match) => match.postId === current.postId && match.start === current.start && match.end === current.end)
      : -1
  })
  const match = createMemo(() => matches()[index()])
  let input: HTMLInputElement | undefined

  const reveal = () => {
    const current = match()
    if (current) jump(current.postId)
  }
  const startIndex = (results: readonly ThreadSearchMatch[], origin: ReturnType<typeof firstVisibleThreadPost>) => {
    if (!origin) return 0
    const above = threadSearchOffsetsAbove(origin.element, origin.top)
    const first = results.findIndex((match) => {
      const number = read.get(match.postId)?.number ?? -1
      return number > origin.number || number === origin.number && !above.has(match.start)
    })
    return Math.max(0, first)
  }
  const change = (text: string) => {
    if (text === query()) return
    const origin = text.trim() ? firstVisibleThreadPost(scroller()) : undefined
    batch(() => {
      setQuery(text)
      setSelected(undefined)
    })
    const results = matches()
    if (!results.length) return
    setSelected(results[startIndex(results, origin)])
    reveal()
  }
  const step = (direction: 1 | -1) => {
    const results = matches()
    if (!results.length) return
    const current = index()
    const next = current < 0
      ? startIndex(results, firstVisibleThreadPost(scroller())) + (direction === -1 ? -1 : 0)
      : current + direction
    setSelected(results[(next + results.length) % results.length])
    reveal()
  }
  const show = () => {
    setOpen(true)
    input?.focus({ preventScroll: true })
    if (input?.value) input.select()
  }
  const close = (restoreFocus = true) => {
    if (!open()) return
    const hadFocus = input?.form?.contains(document.activeElement)
    batch(() => {
      setOpen(false)
      setQuery('')
      setSelected(undefined)
    })
    input = undefined
    if (restoreFocus && hadFocus) scroller()?.focus({ preventScroll: true })
  }

  const onKey = (event: KeyboardEvent) => {
    if (!active() || event.defaultPrevented || event.isComposing || event.altKey) return
    const key = event.key.toLowerCase()
    const find = (event.ctrlKey || event.metaKey) && !event.shiftKey
      && (key === 'f' || event.code === 'KeyF' && !/^[a-z]$/.test(key))
    const cycle = key === 'f3' && !event.ctrlKey && !event.metaKey
    const dismiss = open() && event.key === 'Escape'
    if ((!find && !cycle && !dismiss) || !read.page() || model.gallery || Object.values(model.dialogs).some(Boolean)) return
    event.preventDefault()
    if (dismiss) {
      close()
      return
    }
    event.stopPropagation()
    if (cycle && open() && query().trim()) step(event.shiftKey ? -1 : 1)
    else show()
  }
  window.addEventListener('keydown', onKey, true)
  onCleanup(() => window.removeEventListener('keydown', onKey, true))
  createEffect(on(active, (enabled) => { if (!enabled) close(false) }, { defer: true }))

  return {
    open, query, index, match, change, step, show, close,
    textOf,
    matchesOf: (id: string) => byPost().get(id),
    count: () => matches().length,
    setInput: (element: HTMLInputElement) => { input = element },
  }
}
