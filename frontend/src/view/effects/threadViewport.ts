import { onCleanup } from 'solid-js'

export function usesNativeKeyboardViewport(): boolean {
  return document.querySelector('meta[name="viewport"][content*="interactive-widget=resizes-visual"]') !== null
}

export function observeThreadViewport(
  scroller: HTMLElement,
  column: HTMLElement | undefined,
  canAnchor: () => boolean,
  onChange: () => void,
  onContentResize: () => void,
) {
  const screen = scroller.parentElement
  const page = screen?.parentElement
  const header = screen?.querySelector(':scope > [data-page-header]')
  const composer = screen?.querySelector<HTMLElement>(':scope > [data-composer]')
  if (!screen || !page || !header || !composer) return

  const viewport = usesNativeKeyboardViewport() ? null : window.visualViewport
  const listeners = new AbortController()
  const { signal } = listeners
  const standalone = window.matchMedia('(display-mode: standalone)').matches
  const managesKeyboardLayers = standalone && CSS.supports('-webkit-touch-callout', 'none')
  const keyboardLayers = new Set<HTMLElement>()
  const textInput = 'textarea, input[type="text"], input:not([type])'
  let height = 0
  let headerHeight = 0
  let composerHeight = 0
  let edge = 0
  let lastScrollTop = scroller.scrollTop

  const restorePostLayers = () => {
    for (const post of keyboardLayers) post.removeAttribute('data-keyboard-layer-off')
    keyboardLayers.clear()
  }
  const suspendNearbyPostLayers = () => {
    if (!managesKeyboardLayers) return
    const bounds = scroller.getBoundingClientRect()
    const top = bounds.top - bounds.height
    const bottom = bounds.bottom + bounds.height
    const posts = scroller.querySelectorAll<HTMLElement>('.will-change-transform')
    let first = 0
    let last = posts.length
    while (first < last) {
      const middle = Math.floor((first + last) / 2)
      if (posts[middle].getBoundingClientRect().bottom < top) first = middle + 1
      else last = middle
    }
    const nearby = []
    for (let index = first; index < posts.length; index++) {
      const post = posts[index]
      if (post.getBoundingClientRect().top > bottom) break
      if (!keyboardLayers.has(post)) nearby.push(post)
    }
    for (const post of nearby) {
      post.setAttribute('data-keyboard-layer-off', '')
      keyboardLayers.add(post)
    }
  }
  const clearViewportLimit = () => {
    screen.style.removeProperty('height')
    screen.removeAttribute('data-visual-viewport')
  }
  const syncViewport = () => {
    const active = document.activeElement
    if (viewport?.scale !== 1 || !active?.matches(textInput) || !composer.contains(active)) {
      clearViewportLimit()
      return
    }
    const bottom = viewport.pageTop + viewport.height
    const layoutHeight = standalone ? document.documentElement.clientHeight : page.clientHeight
    if (bottom >= layoutHeight - 1) {
      clearViewportLimit()
      return
    }
    screen.style.height = `${bottom}px`
    screen.setAttribute('data-visual-viewport', '')
  }
  const resize = () => {
    const nextHeight = scroller.clientHeight
    const nextHeaderHeight = header.getBoundingClientRect().height
    const nextComposerHeight = composer.getBoundingClientRect().height
    const insetsChanged = nextHeaderHeight !== headerHeight || nextComposerHeight !== composerHeight
    if (insetsChanged) {
      screen.style.setProperty('--thread-header-height', `${nextHeaderHeight}px`)
      screen.style.setProperty('--thread-composer-height', `${nextComposerHeight}px`)
    }
    const nextEdge = scroller.scrollHeight - nextHeight
    const wasAtBottom = lastScrollTop > 0 && lastScrollTop >= edge - 0.5
    if (wasAtBottom && (nextHeight !== height || insetsChanged) && canAnchor()) {
      scroller.scrollTop = nextEdge
    }
    height = nextHeight
    headerHeight = nextHeaderHeight
    composerHeight = nextComposerHeight
    edge = nextEdge
    lastScrollTop = scroller.scrollTop
    onChange()
  }
  const onScroll = () => {
    if (scroller.clientHeight === height) lastScrollTop = scroller.scrollTop
    onChange()
  }
  const onComposerFocus = (event: FocusEvent) => {
    if (event.target instanceof HTMLElement && event.target.matches(textInput)) {
      suspendNearbyPostLayers()
    }
  }
  const onComposerBlur = (event: FocusEvent) => {
    const next = event.relatedTarget
    if (next instanceof HTMLElement && next.matches(textInput) && composer.contains(next)) return
    clearViewportLimit()
    restorePostLayers()
  }

  const observer = new ResizeObserver((entries) => {
    if (entries.some(({ target }) => target !== column)) resize()
    else {
      edge = scroller.scrollHeight - height
      onContentResize()
    }
  })
  observer.observe(scroller)
  if (column) observer.observe(column)
  observer.observe(header, { box: 'border-box' })
  observer.observe(composer, { box: 'border-box' })
  scroller.addEventListener('scroll', onScroll, { signal })
  composer.addEventListener('focusin', onComposerFocus, { signal })
  composer.addEventListener('focusout', onComposerBlur, { signal })
  viewport?.addEventListener('resize', syncViewport, { signal })
  syncViewport()
  resize()

  onCleanup(() => {
    listeners.abort()
    observer.disconnect()
    restorePostLayers()
    clearViewportLimit()
    screen.style.removeProperty('--thread-header-height')
    screen.style.removeProperty('--thread-composer-height')
  })
}
