import { onCleanup, onMount, type Accessor } from 'solid-js'

export function extendComposerBackground(composer: Accessor<HTMLDivElement | undefined>) {
  onMount(() => {
    const element = composer()
    const viewport = window.visualViewport
    const page = element?.closest('main')
    if (!element || !page || !viewport || !CSS.supports('-webkit-touch-callout', 'none')) return
    if (!CSS.supports('(animation-timeline: scroll(root block)) and (animation-range: 0px 1px)')) return

    const mobileTab = window.matchMedia('(display-mode: browser) and (max-width: 899px)')
    const background = document.createElement('div')
    background.className = 'composer-background-extension'
    background.setAttribute('aria-hidden', 'true')
    background.hidden = true
    page.append(background)

    let restingHeight = viewport.height
    const updateTravel = () => {
      if (background.hidden) return
      background.style.setProperty('--composer-scroll-travel', `${document.documentElement.scrollHeight}px`)
    }
    const update = () => {
      const active = document.activeElement
      if (!mobileTab.matches || !element.contains(active) || !active?.matches('textarea, input:not([type="file"])')) {
        restingHeight = viewport.height
        background.hidden = true
        return
      }

      const layoutHeight = document.documentElement.clientHeight
      const extension = restingHeight - viewport.height
      if (extension <= 0 || layoutHeight >= restingHeight) {
        background.hidden = true
        return
      }

      background.style.top = `${viewport.height}px`
      background.style.height = `${extension}px`
      background.hidden = false
      updateTravel()
    }
    const onFocusOut = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node) || !element.contains(event.relatedTarget)) background.hidden = true
    }

    const observer = new ResizeObserver(updateTravel)
    observer.observe(page)
    element.addEventListener('focusin', update)
    element.addEventListener('focusout', onFocusOut)
    viewport.addEventListener('resize', update)
    window.addEventListener('resize', update)
    mobileTab.addEventListener('change', update)
    update()

    onCleanup(() => {
      observer.disconnect()
      element.removeEventListener('focusin', update)
      element.removeEventListener('focusout', onFocusOut)
      viewport.removeEventListener('resize', update)
      window.removeEventListener('resize', update)
      mobileTab.removeEventListener('change', update)
      background.remove()
    })
  })
}
