import { cva } from 'class-variance-authority'
import { createSignal } from 'solid-js'
import { useI18n } from '../i18n'
import { VolumeIcon } from '../icons/VolumeIcon'
import { VolumeOffIcon } from '../icons/VolumeOffIcon'
import { useIsMobile } from './Gallery/useIsMobile'
import { IconButton } from './IconButton'

const wrapVariants = cva('relative flex flex-none items-center', {
  variants: {
    bridge: {
      above: 'before:absolute before:inset-x-0 before:bottom-full before:h-25 before:content-[""]',
      below: 'z-control before:absolute before:inset-x-0 before:top-full before:h-25 before:content-[""]',
    },
  },
})
const panelVariants = cva('absolute left-1/2 w-1 -translate-x-1/2 cursor-pointer rounded-adj-sm bg-track opacity-0 transition-all duration-200 [touch-action:none]', {
  variants: {
    placement: {
      above: 'bottom-[calc(100%+8px)]',
      below: 'top-[calc(100%+8px)] [box-shadow:0_0_0_6px_var(--color-panel1)]',
    },
    open: {
      true: 'h-volbar opacity-100 before:absolute before:-inset-x-4 before:-inset-y-2 before:content-[""]',
      false: 'pointer-events-none h-0',
    },
  },
})
const fillVariants = cva('pointer-events-none absolute inset-x-0 bottom-0 rounded-adj-sm bg-scrim-fg')

export function MediaVolume(props: {
  volume: number
  muted: boolean
  placement: 'above' | 'below'
  onToggle: () => void
  onVolume: (volume: number) => void
}) {
  const { t } = useI18n()
  const mobile = useIsMobile()
  const [open, setOpen] = createSignal(false)
  const visible = () => !mobile() && open()
  const changeVolume = (event: PointerEvent, element: HTMLElement) => {
    const rect = element.getBoundingClientRect()
    props.onVolume(Math.max(0, Math.min(1, (rect.bottom - event.clientY) / rect.height)))
  }

  return (
    <div
      class={wrapVariants({ bridge: visible() ? props.placement : undefined })}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div
        class={panelVariants({ placement: props.placement, open: visible() })}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          changeVolume(event, event.currentTarget)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) changeVolume(event, event.currentTarget)
        }}
      >
        <div class={fillVariants()} style={{ height: `${props.volume * 100}%` }} />
      </div>
      <IconButton
        size={props.placement === 'above' ? 'sm' : 'md'}
        class={props.placement === 'above' ? '[&_svg]:size-4 [&_svg]:text-scrim-fg' : '[&_svg]:size-4.5'}
        aria-label={t(props.muted || props.volume === 0 ? 'media.unmute' : 'media.mute')}
        onClick={props.onToggle}
      >
        {props.muted || props.volume === 0 ? <VolumeOffIcon /> : <VolumeIcon />}
      </IconButton>
    </div>
  )
}
