import { createEffect, onCleanup } from 'solid-js'
import { createSnowDrift, createSnowDriftCanvas, type SnowDrift } from './snowdrift'
import { createSnowfallRenderer } from './snowfallRenderer'

const postSelector = 'article[data-post]'
const maxFlakes = 1000
const margin = 8

function spawnFlake(width: number, height = 0) {
  const depth = Math.random() ** 1.8
  return {
    x: Math.random() * width,
    y: height ? Math.random() * height : -margin - Math.random() * 14,
    size: 0.9 + depth * 3.2,
    opacity: 0.28 + depth * 0.55,
    speed: 15 + depth * 28 + Math.random() * 4,
    sway: 3 + Math.random() * 10,
    frequency: 0.45 + Math.random() * 1.1,
    phase: Math.random() * Math.PI * 2,
    settles: Math.random() < 0.2,
  }
}

type Flake = ReturnType<typeof spawnFlake>
type PostDrift = { left: number; top: number; snow: SnowDrift }

export function observeSnowfall(layer: HTMLDivElement, settings: { decorations: boolean; falling: boolean }) {
  const particles = new Float32Array(maxFlakes * 4)
  const page = layer.parentElement!
  const virtualized = page.classList.contains('thread-viewport')
  const header = page.querySelector<HTMLElement>('[data-page-header]')
  const composer = page.querySelector<HTMLElement>('[data-composer]')
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const flakes: Flake[] = []
  const postSnow = new WeakMap<HTMLElement, SnowDrift>()
  const postCanvases = new Map<HTMLElement, NonNullable<ReturnType<typeof createSnowDriftCanvas>>>()
  let renderer: ReturnType<typeof createSnowfallRenderer> = null
  let showDrifts = false
  let postDrifts: PostDrift[] = []
  let width = 1
  let floor = 1
  let driftBottom = 1
  let headerBottom = 0
  let scale = 1
  let scroller: HTMLElement | null = null
  let layoutScroll = 0
  let scrollTop = 0
  let timer: number | undefined
  let layoutFrame: number | undefined
  let frame: number | undefined
  let previous: number | undefined
  let time = 0
  let nextDriftPaint = 0

  const drawDrifts = () => {
    for (const [post, view] of postCanvases) view.draw(postSnow.get(post)!, scale)
  }

  const landedOnPost = (flake: Flake, previousBottom: number, bottom: number, shift: number) => {
    for (const { left, top, snow } of postDrifts) {
      const edge = top + shift
      if (edge < headerBottom) continue
      if (edge >= driftBottom - 6 || bottom < edge - snow.depth) break
      const x = flake.x - left
      if (previousBottom > edge || x < 0 || x > snow.width) continue
      const surface = edge - snow.heightAt(x)
      if (previousBottom <= surface && bottom >= surface) {
        snow.deposit(x, flake.size)
        return true
      }
    }
    return false
  }

  const render = (now: number) => {
    if (!renderer) return
    const dt = previous === undefined ? 0 : Math.min(0.05, (now - previous) / 1000)
    previous = now
    time += dt
    const wind = 4 * Math.sin(time * 0.29) + 2.5 * Math.sin(time * 0.67 + 1)
    const scrollShift = layoutScroll - scrollTop
    let offset = 0

    for (let index = 0; index < flakes.length; index++) {
      const flake = flakes[index]
      const previousBottom = flake.y + flake.size / 2
      flake.x += (wind + flake.sway * Math.sin(time * flake.frequency + flake.phase)) * dt
      flake.y += flake.speed * dt
      if (flake.x < -margin) flake.x += width + 2 * margin
      else if (flake.x > width + margin) flake.x -= width + 2 * margin

      const bottom = flake.y + flake.size / 2
      if (flake.y - flake.size / 2 >= floor || flake.settles && landedOnPost(flake, previousBottom, bottom, scrollShift)) {
        flakes[index] = spawnFlake(width)
        continue
      }
      if (flake.y < -4) continue

      particles[offset++] = flake.x
      particles[offset++] = flake.y
      particles[offset++] = flake.size
      particles[offset++] = flake.opacity
    }

    renderer.draw(particles, offset / 4, width, floor)
    if (now >= nextDriftPaint) {
      drawDrifts()
      nextDriftPaint = now + 125
    }
    frame = requestAnimationFrame(render)
  }

  const setSnowVisible = (visible: boolean) => {
    if (renderer) renderer.canvas.hidden = !visible
    for (const view of postCanvases.values()) view.canvas.hidden = !visible
  }

  const stopAnimation = () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = previous = undefined
  }

  const pause = () => {
    stopAnimation()
    setSnowVisible(false)
  }

  const removeRenderer = () => {
    stopAnimation()
    renderer?.dispose?.()
    renderer?.canvas.remove()
    renderer = null
    flakes.length = 0
  }

  const arrange = () => {
    timer = layoutFrame = undefined
    const area = layer.getBoundingClientRect()
    const bounds = page.getBoundingClientRect()
    const left = Math.max(area.left, bounds.left)
    const nextWidth = Math.round(Math.min(area.right, bounds.right) - left)
    headerBottom = Math.max(0, (header?.getBoundingClientRect().bottom ?? area.top) - area.top)
    const composerTop = (composer?.getBoundingClientRect().top ?? area.bottom) - area.top
    floor = Math.min(area.bottom, bounds.bottom) - area.top
    driftBottom = Math.min(floor, composerTop)
    if (nextWidth < 24 || floor < 48) {
      pause()
      return
    }

    if (width !== nextWidth) {
      for (const flake of flakes) flake.x *= nextWidth / width
      width = nextWidth
    }
    scale = Math.min(window.devicePixelRatio || 1, 1.5)

    scroller = page.querySelector<HTMLElement>('[data-thread-scroll], [data-board-scroll]')
    layoutScroll = scrollTop = scroller?.scrollTop ?? 0
    const postHost = virtualized ? page.querySelector('[data-thread-posts]') : scroller ?? page
    const posts = showDrifts ? postHost?.querySelectorAll<HTMLElement>(postSelector) : undefined
    const decorated = new Set<HTMLElement>()
    postDrifts = []
    for (const post of posts ?? []) {
      const rect = post.getBoundingClientRect()
      const top = rect.top - area.top
      const driftWidth = Math.floor(rect.width) - margin * 2
      const x = rect.left - left + margin
      const visible = top >= headerBottom && top < driftBottom - 6 && x + driftWidth > 0 && x < width
      if (driftWidth < 20 || !virtualized && !visible) continue

      let view = postCanvases.get(post)
      if (!view) {
        view = createSnowDriftCanvas() ?? undefined
        if (!view) continue
        view.canvas.style.zIndex = '2'
        post.append(view.canvas)
        postCanvases.set(post, view)
        resizeObserver.observe(post)
      }
      let snow = postSnow.get(post)
      if (snow?.width !== driftWidth) {
        snow = createSnowDrift(driftWidth)
        postSnow.set(post, snow)
      }
      view.canvas.style.left = `${margin - post.clientLeft}px`
      view.canvas.style.top = `${-snow.depth - post.clientTop}px`
      if (visible) postDrifts.push({ left: x, top, snow })
      decorated.add(post)
    }
    for (const [post, view] of postCanvases) {
      if (decorated.has(post)) continue
      resizeObserver.unobserve(post)
      view.canvas.remove()
      postCanvases.delete(post)
    }
    postDrifts.sort((a, b) => a.top - b.top)

    if (renderer) {
      const count = Math.min(maxFlakes, Math.round(width * floor / 1250))
      flakes.length = count
      for (let index = 0; index < count; index++) flakes[index] ??= spawnFlake(width, floor)
      const { canvas } = renderer
      canvas.style.left = `${left - area.left}px`
      canvas.style.width = `${width}px`
      canvas.style.height = `${floor}px`
      const pixelWidth = Math.round(width * scale)
      const pixelHeight = Math.round(floor * scale)
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight
      if (frame === undefined) frame = requestAnimationFrame(render)
    }
    drawDrifts()
    setSnowVisible(true)
  }

  const schedule = () => {
    if ((showDrifts || renderer) && timer === undefined && layoutFrame === undefined && !document.hidden) {
      timer = window.setTimeout(arrange, 100)
    }
  }

  const onScroll = (event: Event) => {
    if (!showDrifts) return
    if (event.target === scroller) scrollTop = scroller?.scrollTop ?? 0
    if (event.target === document || event.target instanceof Node && page.contains(event.target)) schedule()
  }

  const cancelLayout = () => {
    window.clearTimeout(timer)
    if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame)
    timer = layoutFrame = undefined
  }

  const update = () => {
    showDrifts = settings.decorations
    const falling = settings.falling && !motion.matches
    cancelLayout()
    if (!falling) removeRenderer()
    if (document.hidden) {
      pause()
      return
    }
    if (falling && !renderer) {
      renderer = createSnowfallRenderer(maxFlakes)
      if (renderer) {
        renderer.canvas.style.top = '0'
        layer.append(renderer.canvas)
      }
    }
    arrange()
  }

  const resizeObserver = new ResizeObserver(schedule)
  resizeObserver.observe(layer)
  resizeObserver.observe(page)
  if (header) resizeObserver.observe(header)
  if (composer) resizeObserver.observe(composer)
  const postObserver = new MutationObserver(records => {
    if (!showDrifts || document.hidden) return
    const changed = records.some(({ addedNodes, removedNodes }) => [...addedNodes, ...removedNodes].some(
      node => node instanceof Element && (node.matches(postSelector) || node.querySelector(postSelector)),
    ))
    if (!changed) return
    if (virtualized) {
      if (layoutFrame !== undefined) return
      window.clearTimeout(timer)
      timer = undefined
      layoutFrame = requestAnimationFrame(arrange)
    } else {
      schedule()
    }
  })
  postObserver.observe(page.querySelector('[data-thread-posts]') ?? page, { childList: true, subtree: true })
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  document.addEventListener('visibilitychange', update)
  motion.addEventListener('change', update)
  createEffect(update)

  onCleanup(() => {
    cancelLayout()
    removeRenderer()
    resizeObserver.disconnect()
    postObserver.disconnect()
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('visibilitychange', update)
    motion.removeEventListener('change', update)
    for (const view of postCanvases.values()) view.canvas.remove()
  })
}
