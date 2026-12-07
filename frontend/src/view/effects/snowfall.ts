import { onCleanup } from 'solid-js'

const postSelector = 'article[data-post]'
const baseWidth = 440
const baseSpawnDelay = 380
const minSpawnDelay = 100
const maxFlakes = 80
const swayOffsets = [0, 0.7, 1, 0.7, 0, -0.7, -1, -0.7, 0]

export function observeSnowfall(layer: HTMLDivElement) {
  const page = layer.parentElement!
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const flakes = new Map<HTMLElement, Animation>()
  let timer: number | undefined

  const remove = (flake: HTMLElement) => {
    const animation = flakes.get(flake)
    if (animation) {
      animation.onfinish = null
      animation.cancel()
    }
    flakes.delete(flake)
    flake.remove()
  }

  const animate = (flake: HTMLElement, frames: Keyframe[], duration: number, done: () => void) => {
    flakes.get(flake)?.cancel()
    const animation = flake.animate(frames, { duration, fill: 'forwards' })
    flakes.set(flake, animation)
    animation.onfinish = done
    if (document.hidden) animation.pause()
  }

  const spawn = () => {
    const { left, right } = page.getBoundingClientRect()
    const width = Math.min(right, layer.clientWidth) - left
    const delay = Math.max(minSpawnDelay, baseSpawnDelay * baseWidth / Math.max(baseWidth, width))
    timer = window.setTimeout(spawn, delay)
    if (flakes.size >= maxFlakes || width < 24) return
    const height = layer.clientHeight
    if (height < 80) return

    const x = left + 10 + Math.random() * (width - 20)
    const size = 1.5 + Math.random() * 2.5
    const opacity = 0.36 + Math.random() * 0.44
    const speed = 80 + Math.random() * 55
    const sway = Math.min(30 + Math.random() * 22, x - left, left + width - x)
    const direction = Math.random() < 0.5 ? -1 : 1
    const bottom = height + 6
    const hit = Math.random() < 0.6
      ? document.elementFromPoint(x, height * (0.14 + Math.random() * 0.72))?.closest<HTMLElement>(postSelector)
      : null
    const post = hit && page.contains(hit) ? hit : null
    const edge = post?.getBoundingClientRect()
    const landingY = edge && edge.top > 16 && x > edge.left + 8 && x < edge.right - 8
      ? edge.top - size / 2
      : bottom
    const flake = document.createElement('span')
    flake.className = 'snowflake'
    flake.setAttribute('aria-hidden', 'true')
    flake.style.width = `${size}px`
    flake.style.height = `${size}px`
    flake.style.opacity = String(opacity)
    layer.append(flake)

    const fall = (from: number, to: number, done: () => void) => {
      const distance = to - from
      const amplitude = direction * sway * Math.min(1, distance / 250)
      const frames = swayOffsets.map((offset, index) => {
        const y = from + distance * index / (swayOffsets.length - 1)
        return { transform: `translate(${x + amplitude * offset}px, ${y}px)` }
      })
      animate(flake, frames, distance / speed * 1000, done)
    }

    fall(-6, landingY, () => {
      if (landingY === bottom) {
        remove(flake)
        return
      }

      const current = post?.isConnected ? post.getBoundingClientRect() : null
      if (post && current && Math.abs(current.top - size / 2 - landingY) < 4
        && x > current.left + 8 && x < current.right - 8
        && document.elementFromPoint(x, current.top + 4)?.closest(postSelector) === post) {
        post.append(flake)
        flake.style.left = `${x - current.left - post.clientLeft}px`
        flake.style.top = `${-size / 2 - post.clientTop}px`
        animate(flake, [{ opacity }, { opacity, offset: 0.55 }, { opacity: 0 }], 7000 + Math.random() * 6000, () => remove(flake))
      } else {
        fall(landingY, bottom, () => remove(flake))
      }
    })
  }

  const stopSpawning = () => {
    window.clearTimeout(timer)
    timer = undefined
  }

  const clear = () => {
    stopSpawning()
    for (const flake of flakes.keys()) remove(flake)
  }

  const update = () => {
    if (motion.matches) {
      clear()
    } else if (document.hidden) {
      stopSpawning()
      for (const animation of flakes.values()) {
        if (animation.playState === 'running') animation.pause()
      }
    } else if (timer === undefined) {
      for (const animation of flakes.values()) {
        if (animation.playState === 'paused') animation.play()
      }
      if (flakes.size === 0) spawn()
      else timer = window.setTimeout(spawn, baseSpawnDelay)
    }
  }

  document.addEventListener('visibilitychange', update)
  motion.addEventListener('change', update)
  update()
  onCleanup(() => {
    document.removeEventListener('visibilitychange', update)
    motion.removeEventListener('change', update)
    clear()
  })
}
