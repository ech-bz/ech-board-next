import { onCleanup } from 'solid-js'

const postSelector = 'article[data-post]'
const composerSelector = '[data-composer]'
const baseWidth = 440
const baseSpawnDelay = 380
const minSpawnDelay = 100
const maxFlakes = 100
const swayOffsets = [0, 0.7, 1, 0.7, 0, -0.7, -1, -0.7, 0]

function createFlake() {
  const element = document.createElement('span')
  const size = 1.5 + Math.random() * 2.5
  element.className = 'snowflake'
  element.setAttribute('aria-hidden', 'true')
  element.style.width = `${size}px`
  element.style.height = `${size}px`
  const effect = new KeyframeEffect(element, [], { iterations: Infinity, fill: 'both' })
  return {
    element,
    effect,
    animation: new Animation(effect, document.timeline),
    size,
    opacity: 0.36 + Math.random() * 0.44,
    speed: 80 + Math.random() * 55,
    sway: (30 + Math.random() * 22) * (Math.random() < 0.5 ? -1 : 1),
    position: Math.random(),
    linger: 7000 + Math.random() * 6000,
    landing: null as number | null,
  }
}

type Flake = ReturnType<typeof createFlake>

type Surface = {
  element: HTMLElement
  left: number
  top: number
  origin: number
  minX: number
  maxX: number
}

function playFlake(flake: Flake, x: number, from: number, to: number, sway: number, linger = 0) {
  const distance = to - from
  const fallDuration = distance / flake.speed * 1000
  const duration = fallDuration + linger
  const landingOffset = fallDuration / duration
  const amplitude = sway * Math.min(1, distance / 250)
  const frames: Keyframe[] = swayOffsets.map((offset, index) => {
    const progress = index / (swayOffsets.length - 1)
    return {
      offset: progress * landingOffset,
      transform: `translate(${x + amplitude * offset}px, ${from + distance * progress}px)`,
      opacity: flake.opacity,
    }
  })
  if (linger) {
    const transform = frames[frames.length - 1]!.transform
    frames.push(
      { offset: landingOffset + (1 - landingOffset) * 0.55, transform, opacity: flake.opacity },
      { offset: 1, transform, opacity: 0 },
    )
  }
  const previous = flake.effect.getTiming().duration
  const time = flake.animation.currentTime
  flake.effect.setKeyframes(frames)
  flake.effect.updateTiming({ duration })
  flake.animation.currentTime = typeof previous === 'number' && previous > 0 && typeof time === 'number'
    ? (time % previous) / previous * duration
    : Math.random() * duration
  flake.animation.play()
}

function parkFlake({ element, animation }: Flake) {
  animation.cancel()
  element.remove()
}

export function observeSnowfall(layer: HTMLDivElement) {
  const page = layer.parentElement!
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const flakes: Flake[] = []
  let previousLeft = 0
  let previousWidth = 0
  let previousHeight = 0
  let timer: number | undefined

  const arrange = () => {
    window.clearTimeout(timer)
    timer = undefined
    if (motion.matches || document.hidden) return

    const area = layer.getBoundingClientRect()
    const bounds = page.getBoundingClientRect()
    const left = Math.max(area.left, bounds.left)
    const right = Math.min(area.right, bounds.right)
    const width = right - left
    const height = area.height
    const delay = Math.max(minSpawnDelay, baseSpawnDelay * baseWidth / Math.max(baseWidth, width))
    const canSnow = width >= 24 && height >= 80
    const settleCount = canSnow ? Math.min(Math.round(3000 / delay), Math.floor(maxFlakes / 4)) : 0
    const fallCount = canSnow ? Math.min(maxFlakes - settleCount, Math.round(height * 8 / delay)) : 0
    const resized = left - area.left !== previousLeft || width !== previousWidth || height !== previousHeight

    const posts = new Map<HTMLElement, { x: number; width: number; top: number; inset: number }>()
    if (settleCount) {
      for (const post of page.querySelectorAll<HTMLElement>(postSelector)) {
        const rect = post.getBoundingClientRect()
        const start = Math.max(left, rect.left + 8)
        const end = Math.min(right, rect.right - 8)
        if (start >= end || rect.top < area.top + 16 || rect.top >= area.bottom - 16
          || document.elementFromPoint((start + end) / 2, rect.top + 4)?.closest(postSelector) !== post) continue
        posts.set(post, {
          x: start - rect.left - post.clientLeft,
          width: end - start,
          top: rect.top - area.top,
          inset: post.clientTop,
        })
      }
    }

    previousLeft = left - area.left
    previousWidth = width
    previousHeight = height

    const composer = fallCount ? page.querySelector<HTMLElement>(composerSelector) : null
    const input = composer?.querySelector<HTMLTextAreaElement>('[data-composer-content] textarea')
    let surface: Surface | null = null
    if (composer && input) {
      const rect = input.getBoundingClientRect()
      const radius = Number.parseFloat(getComputedStyle(input).borderTopLeftRadius) || 0
      const start = Math.max(left, rect.left + radius)
      const end = Math.min(right, rect.right - radius)
      if (start < end && rect.top > area.top + 16 && rect.top < area.bottom - 16) {
        const box = composer.getBoundingClientRect()
        surface = {
          element: composer,
          left: box.left + composer.clientLeft,
          top: rect.top - area.top,
          origin: box.top + composer.clientTop - area.top,
          minX: start,
          maxX: end,
        }
      }
    }

    for (let index = 0; index < fallCount; index++) {
      const flake = flakes[index] ??= createFlake()
      const x = 10 + flake.position * (width - 20)
      const sway = Math.sign(flake.sway) * Math.min(Math.abs(flake.sway), x, width - x)
      const landable = surface && left + x >= surface.minX && left + x <= surface.maxX ? surface : null
      const landing = landable ? landable.top - landable.origin - flake.size / 2 : null
      const parent = landable?.element ?? layer
      const changed = flake.element.parentElement !== parent || flake.landing !== landing
      if (!changed && !resized) continue
      if (flake.element.parentElement !== parent) parent.append(flake.element)
      flake.landing = landing
      if (landable && landing !== null) {
        playFlake(flake, left + x - landable.left, -6 - landable.origin, landing, sway, flake.linger)
      } else {
        playFlake(flake, previousLeft + x, -6, height + 6, sway)
      }
    }

    const targets = [...posts.keys()]
    const activeCount = fallCount + (targets.length ? settleCount : 0)
    for (let index = fallCount; index < activeCount; index++) {
      const flake = flakes[index] ??= createFlake()
      const current = flake.element.parentElement
      const post = current && posts.has(current)
        ? current
        : targets[Math.floor(Math.random() * targets.length)]!
      if (post === current && !resized) continue
      const target = posts.get(post)!
      if (post !== current) post.append(flake.element)
      const top = -flake.size / 2 - target.inset
      playFlake(flake, target.x + flake.position * target.width, top - target.top - 6, top, flake.sway, flake.linger)
    }
    for (let index = activeCount; index < flakes.length; index++) {
      const flake = flakes[index]!
      if (flake.element.parentElement) parkFlake(flake)
    }
  }

  const schedule = () => {
    if (motion.matches || document.hidden) return
    window.clearTimeout(timer)
    timer = window.setTimeout(arrange, 160)
  }

  const onScroll = (event: Event) => {
    if (event.target === document || event.target instanceof Node && page.contains(event.target)) schedule()
  }

  const resizeObserver = new ResizeObserver(schedule)
  const postObserver = new MutationObserver((records) => {
    if (records.some(({ addedNodes, removedNodes }) => [...addedNodes, ...removedNodes].some(
      node => node instanceof Element && (node.matches(postSelector) || node.querySelector(postSelector)),
    ))) schedule()
  })

  const update = () => {
    if (motion.matches || document.hidden) {
      window.clearTimeout(timer)
      timer = undefined
      for (const flake of flakes) {
        if (motion.matches) parkFlake(flake)
        else if (flake.animation.playState === 'running') flake.animation.pause()
      }
      return
    }
    arrange()
    for (const { animation } of flakes) {
      if (animation.playState === 'paused') animation.play()
    }
  }

  resizeObserver.observe(layer)
  resizeObserver.observe(page)
  const composer = page.querySelector<HTMLElement>(composerSelector)
  if (composer) resizeObserver.observe(composer)
  const composerInput = composer?.querySelector('[data-composer-content] textarea')
  if (composerInput) resizeObserver.observe(composerInput)
  postObserver.observe(page.querySelector('[data-thread-posts]') ?? page, { childList: true, subtree: true })
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  document.addEventListener('visibilitychange', update)
  motion.addEventListener('change', update)
  update()
  onCleanup(() => {
    resizeObserver.disconnect()
    postObserver.disconnect()
    document.removeEventListener('scroll', onScroll, true)
    document.removeEventListener('visibilitychange', update)
    motion.removeEventListener('change', update)
    window.clearTimeout(timer)
    for (const flake of flakes) parkFlake(flake)
  })
}
