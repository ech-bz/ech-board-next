import { cva } from 'class-variance-authority'
import { clsx } from 'clsx'

const ringVariants = cva('size-6 animate-spin')
const RADIUS = 8
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function ProgressRing(props: { progress: number; class?: string }) {
  const fill = () => Math.min(1, Math.max(0, props.progress))
  return (
    <svg class={clsx(ringVariants(), props.class)} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r={RADIUS} stroke="currentColor" stroke-opacity="0.25" stroke-width="2" />
      <circle
        cx="10"
        cy="10"
        r={RADIUS}
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-dasharray={String(CIRCUMFERENCE)}
        stroke-dashoffset={String(CIRCUMFERENCE * (1 - fill()))}
      />
    </svg>
  )
}
