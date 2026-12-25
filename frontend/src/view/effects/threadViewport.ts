import { createEffect, on, onCleanup } from 'solid-js'
import { threadVisibleBounds } from './scroll'

export interface ThreadPostBounds {
  top: number
  bottom: number
  postMargin: number
}

export function usesNativeKeyboardViewport(): boolean {
  return document.querySelector('meta[name="viewport"][content*="interactive-widget=resizes-visual"]') !== null
}

export function observeThreadViewport(
  scroller: HTMLElement,
  column: HTMLElement | undefined,
  active: () => boolean,
  canAnchor: () => boolean,
  onChange: () => void,
) {
  const screen = scroller.closest<HTMLElement>('.thread-viewport')
  const page = screen?.parentElement
  const header = screen?.querySelector(':scope > [data-page-header]')
  const composer = screen?.querySelector<HTMLElement>(':scope > [data-composer]')
  if (!screen || !page || !header || !composer) return

  const viewport = usesNativeKeyboardViewport() ? null : window.visualViewport
  const listeners = new AbortController()
  const { signal } = listeners
  const standalone = window.matchMedia('(display-mode: standalone)').matches
  const textInput = 'textarea, input[type="text"], input:not([type])'
  let height = 0
  let headerHeight = 0
  let composerHeight = 0
  let scrollbarWidth = 0
  let edge = 0
  let lastScrollTop = scroller.scrollTop
  let postBoundsAtStart: ThreadPostBounds | undefined

  const clearViewportLimit = () => {
    screen.style.removeProperty('height')
    screen.removeAttribute('data-visual-viewport')
  }
  const syncViewport = () => {
    if (!active()) return
    const focused = document.activeElement
    if (viewport?.scale !== 1 || !focused?.matches(textInput) || !composer.contains(focused)) {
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
  const measurePostBounds = () => {
    const post = column?.querySelector('article[data-post]')
    if (!column || !post) return
    const { top, bottom } = threadVisibleBounds(scroller)
    const origin = scroller.scrollTop + column.getBoundingClientRect().top
      + (parseFloat(getComputedStyle(column).paddingTop) || 0)
    postBoundsAtStart = {
      top: top - origin,
      bottom: bottom - origin,
      postMargin: parseFloat(getComputedStyle(post).marginBottom) || 0,
    }
  }
  const resize = () => {
    const nextScrollbarWidth = scroller.offsetWidth - scroller.clientWidth
    if (nextScrollbarWidth !== scrollbarWidth) {
      scrollbarWidth = nextScrollbarWidth
      screen.style.setProperty('--thread-scrollbar-width', scrollbarWidth ? `${scrollbarWidth}px` : '')
    }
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
    measurePostBounds()
    onChange()
  }
  const onComposerBlur = (event: FocusEvent) => {
    const next = event.relatedTarget
    if (next instanceof HTMLElement && next.matches(textInput) && composer.contains(next)) return
    clearViewportLimit()
  }

  const observer = new ResizeObserver((entries) => {
    if (!active()) return
    if (entries.some(({ target }) => target !== column)) resize()
    else {
      edge = scroller.scrollHeight - height
      measurePostBounds()
      onChange()
    }
  })
  observer.observe(scroller)
  if (column) observer.observe(column)
  observer.observe(header, { box: 'border-box' })
  observer.observe(composer, { box: 'border-box' })
  scroller.addEventListener('scroll', onChange, { passive: true, signal })
  composer.addEventListener('focusout', onComposerBlur, { signal })
  viewport?.addEventListener('resize', syncViewport, { signal })
  createEffect(on(active, (visible) => {
    if (!visible) return
    syncViewport()
    resize()
  }))

  onCleanup(() => {
    listeners.abort()
    observer.disconnect()
    clearViewportLimit()
    screen.style.removeProperty('--thread-header-height')
    screen.style.removeProperty('--thread-composer-height')
    screen.style.removeProperty('--thread-scrollbar-width')
  })
  return {
    recordScroll(y: number, currentHeight: number) {
      if (currentHeight === height) lastScrollTop = y
    },
    postBounds(y: number): ThreadPostBounds | undefined {
      if (!postBoundsAtStart) return
      const { top, bottom, postMargin } = postBoundsAtStart
      return { top: y + top, bottom: y + bottom, postMargin }
    },
  }
}
