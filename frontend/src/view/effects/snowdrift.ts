export function createSnowDrift(width: number) {
  const depth = 12
  const segments = Math.max(2, Math.ceil(width / 12))
  const step = width / segments
  const heights = new Float32Array(segments + 1)
  const phase = Math.random() * Math.PI * 2
  const taper = (index: number) => Math.min(1, Math.min(index, segments - index) * step / 15)
  for (let index = 0; index <= segments; index++) {
    const position = index / segments
    const ripple = Math.cos(position * Math.PI * 5 + phase)
    heights[index] = taper(index) * (2.5 + 1.7 * ripple)
  }

  return {
    width, depth, step, heights,
    dirty: true,
    heightAt(x: number) {
      const position = Math.min(segments, Math.max(0, x / step))
      const index = Math.floor(position)
      return heights[index] + ((heights[index + 1] ?? heights[index]) - heights[index]) * (position - index)
    },
    deposit(x: number, size: number) {
      const center = Math.round(x / step)
      for (let offset = -1; offset <= 1; offset++) {
        const index = center + offset
        if (index < 0 || index > segments) continue
        const edge = taper(index)
        const amount = size * (offset ? 0.13 : 0.32) * edge
        const next = Math.min(depth * edge, heights[index] + amount)
        if (next !== heights[index]) {
          heights[index] = next
          this.dirty = true
        }
      }
    },
  }
}

export type SnowDrift = ReturnType<typeof createSnowDrift>

export function createSnowDriftCanvas() {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.position = 'absolute'
  canvas.style.pointerEvents = 'none'
  const brush = canvas.getContext('2d')
  if (!brush) return null
  let painted: SnowDrift | undefined

  return {
    canvas,
    draw(drift: SnowDrift, scale: number) {
      const { width, depth, step, heights } = drift
      const height = depth + 2
      const pixelWidth = Math.max(1, Math.round(width * scale))
      const pixelHeight = Math.round(height * scale)
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      else if (canvas.height === pixelHeight && painted === drift && !drift.dirty) return
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`

      brush.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0)
      brush.clearRect(0, 0, width, height)
      let peak = 0
      brush.beginPath()
      brush.moveTo(0, depth - heights[0])
      for (let index = 1; index < heights.length; index++) {
        const previous = heights[index - 1]
        const next = heights[index]
        brush.quadraticCurveTo((index - 1) * step, depth - previous, (index - 0.5) * step, depth - (previous + next) / 2)
        peak = Math.max(peak, previous, next)
      }
      brush.lineTo(width, depth - heights[heights.length - 1])
      brush.lineTo(width, height)
      brush.lineTo(0, height)
      brush.closePath()
      const color = brush.createLinearGradient(0, depth - peak, 0, height)
      color.addColorStop(0, '#fdfefe')
      color.addColorStop(0.62, '#edf6ff')
      color.addColorStop(1, 'rgba(161, 190, 219, 0.55)')
      brush.fillStyle = color
      brush.fill()
      painted = drift
      drift.dirty = false
    },
  }
}
