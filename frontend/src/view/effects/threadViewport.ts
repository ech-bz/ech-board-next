import { createEffect, on, onCleanup } from 'solid-js'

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
  let edge = 0
  let lastScrollTop = scroller.scrollTop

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
  })
  return (y: number, currentHeight: number) => {
    if (currentHeight === height) lastScrollTop = y
  }
}
