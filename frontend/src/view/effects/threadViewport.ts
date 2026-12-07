import { onCleanup } from 'solid-js'

export function observeThreadViewport(
  scroller: HTMLElement,
  column: HTMLElement | undefined,
  canAnchor: () => boolean,
  onChange: () => void,
  onContentResize: () => void,
) {
  const screen = scroller.parentElement
  const header = screen?.querySelector(':scope > [data-page-header]')
  const composer = screen?.querySelector<HTMLElement>(':scope > [data-composer]')
  if (!screen || !header || !composer) return

  const viewport = window.visualViewport
  const listeners = new AbortController()
  const { signal } = listeners
  const managesKeyboardLayers = window.matchMedia('(display-mode: standalone)').matches && CSS.supports('-webkit-touch-callout', 'none')
  const keyboardLayers = new Set<HTMLElement>()
  let height = 0
  let headerHeight = 0
  let visibleHeight = 0
  let heightBeforeKeyboard = 0
  let lastScrollTop = scroller.scrollTop
  let scrolling = false
  let paused = false

  const resumeScroll = () => {
    if (!paused) return
    paused = false
    scroller.style.removeProperty('overflow-y')
  }
  const clearComposerOffset = () => composer.style.removeProperty('--thread-height-before-keyboard')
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
  const resize = () => {
    const focused = composer.contains(document.activeElement)
    const layoutHeight = document.documentElement.clientHeight
    const pageOffset = window.scrollY
    const usesVisualHeight = viewport && focused
      && viewport.height + Math.max(0, pageOffset, viewport.offsetTop) < layoutHeight - 1
    screen.toggleAttribute('data-visual-viewport', Boolean(usesVisualHeight))
    if (usesVisualHeight) screen.style.setProperty('--thread-viewport-height', `${viewport.height}px`)
    else screen.style.removeProperty('--thread-viewport-height')

    const nextHeight = scroller.clientHeight
    const delta = height ? height - nextHeight : 0
    if (delta > 0) heightBeforeKeyboard = focused ? heightBeforeKeyboard || height : 0
    const keepAnchor = heightBeforeKeyboard > 0
    if (nextHeight >= heightBeforeKeyboard) {
      heightBeforeKeyboard = 0
      clearComposerOffset()
    }

    const y = scroller.scrollTop
    const clamped = delta < 0 && y >= scroller.scrollHeight - nextHeight - 0.5
    screen.toggleAttribute('data-keyboard-open', heightBeforeKeyboard > 0)
    if (!focused && !heightBeforeKeyboard) restorePostLayers()
    const nextHeaderHeight = header.getBoundingClientRect().height
    const composerHeight = composer.getBoundingClientRect().height
    const nextVisibleHeight = nextHeight - composerHeight
    const insetsChanged = nextHeaderHeight !== headerHeight || nextVisibleHeight !== visibleHeight
    const pinBottom = !delta && insetsChanged && y > 0 && y >= scroller.scrollHeight - nextHeight - 0.5
    screen.style.setProperty('--thread-header-height', `${nextHeaderHeight}px`)
    screen.style.setProperty('--thread-composer-height', `${composerHeight}px`)

    if ((pinBottom || delta && keepAnchor) && canAnchor()) {
      const previousY = clamped ? Math.max(lastScrollTop, y) : y
      const edge = scroller.scrollHeight - nextHeight
      const target = Math.max(0, pinBottom ? edge : Math.min(edge, previousY + visibleHeight - nextVisibleHeight))
      if (Math.abs(target - scroller.scrollTop) > 0.5) scroller.scrollTop = target
    }
    if (delta) resumeScroll()
    height = nextHeight
    headerHeight = nextHeaderHeight
    visibleHeight = nextVisibleHeight
    lastScrollTop = scroller.scrollTop
    if (viewport && focused && pageOffset > 0 && heightBeforeKeyboard > layoutHeight
      && Math.abs(viewport.height + pageOffset - layoutHeight) <= 1
      && document.documentElement.scrollHeight <= layoutHeight) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    onChange()
  }
  const onScroll = () => {
    scrolling = true
    if (scroller.clientHeight === height) lastScrollTop = scroller.scrollTop
    onChange()
  }
  const onScrollEnd = () => {
    scrolling = false
    resumeScroll()
  }
  const onComposerFocus = (event: FocusEvent) => {
    clearComposerOffset()
    if (event.target instanceof HTMLElement && event.target.matches('textarea, input[type="text"], input:not([type])')) {
      suspendNearbyPostLayers()
    }
  }
  const onComposerBlur = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && composer.contains(event.relatedTarget)) return
    if (!heightBeforeKeyboard) {
      restorePostLayers()
      return
    }
    suspendNearbyPostLayers()
    composer.style.setProperty('--thread-height-before-keyboard', `${heightBeforeKeyboard}px`)
    if (!scrolling) return
    paused = true
    scroller.style.overflowY = 'hidden'
  }

  const observer = new ResizeObserver((entries) => {
    if (entries.some(({ target }) => target !== column)) resize()
    else onContentResize()
  })
  observer.observe(scroller)
  if (column) observer.observe(column)
  observer.observe(header, { box: 'border-box' })
  observer.observe(composer, { box: 'border-box' })
  scroller.addEventListener('scroll', onScroll, { signal })
  scroller.addEventListener('scrollend', onScrollEnd, { signal })
  scroller.addEventListener('pointerdown', resumeScroll, { signal })
  document.addEventListener('focusin', resumeScroll, { signal })
  composer.addEventListener('focusin', onComposerFocus, { signal })
  composer.addEventListener('focusout', onComposerBlur, { signal })
  viewport?.addEventListener('resize', resize, { signal })
  window.addEventListener('resize', resize, { signal })
  resize()

  onCleanup(() => {
    listeners.abort()
    observer.disconnect()
    resumeScroll()
    clearComposerOffset()
    restorePostLayers()
    screen.removeAttribute('data-visual-viewport')
    screen.removeAttribute('data-keyboard-open')
    screen.style.removeProperty('--thread-viewport-height')
    screen.style.removeProperty('--thread-header-height')
    screen.style.removeProperty('--thread-composer-height')
  })
}
