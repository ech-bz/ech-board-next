import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { toHex } from '../../model/content/hex'
import { reactionUrl } from '../../model/content/reactions'
import { useForumModel } from '../bindings/forum'
import { observeOverlayAnchor, overlayPosition, threadOverlayFor } from '../effects/threadOverlay'
import { useI18n } from '../i18n'
import { RetryImage } from './RetryImage'


const coarsePointer = window.matchMedia('(pointer: coarse)')

export function ReactionPicker(props: {
  glyph: string | null
  relayUrl: string
  boardId: string
  reactions: Uint8Array[]
  busy: boolean
  onPick: (hex: string) => void
}) {
  const { t } = useI18n()
  const model = useForumModel()
  const [open, setOpen] = createSignal(false)
  let button: HTMLButtonElement | undefined
  let closeTimer: number | null = null
  const canHover = !coarsePointer.matches

  const clearCloseTimer = () => {
    if (closeTimer != null) {
      window.clearTimeout(closeTimer)
      closeTimer = null
    }
  }

  const closePicker = () => {
    clearCloseTimer()
    setOpen(false)
  }

  const scheduleClose = () => {
    clearCloseTimer()
    closeTimer = window.setTimeout(closePicker, 150)
  }

  const openPicker = () => {
    clearCloseTimer()
    setOpen(true)
  }

  onCleanup(clearCloseTimer)

  return (
    <Show when={props.glyph}>
      {(glyph) => (
        <>
          <button type="button"
            ref={button}
            data-overhang=""
            class={`flex-none inline-flex items-center justify-center text-fg border-0 cursor-pointer disabled:opacity-45 disabled:cursor-default size-6 rounded-full ${'post-reactions absolute -bottom-1.5 -right-3 z-control bg-panel3 opacity-50 aria-expanded:z-50 aria-expanded:opacity-100'}`}
            aria-label={t('post.reactions')}
            aria-expanded={open()}
            style={{ '--glyph': `url("${glyph()}")` }}
            onMouseEnter={canHover ? openPicker : undefined}
            onClick={(e) => {
              e.stopPropagation()
              if (open()) closePicker()
              else openPicker()
            }}
          />
          <Show when={open()}>{(_opened) => {
            const mount = button && threadOverlayFor(button)
            const [panel, setPanel] = createSignal<HTMLDivElement>()
            const [pos, setPos] = createSignal<ReturnType<typeof overlayPosition>>()

            createEffect(() => {
              if (!open()) return
              const onDown = (e: MouseEvent | TouchEvent) => {
                const target = e.target as Node
                if (button?.contains(target) || panel()?.contains(target)) return
                closePicker()
              }
              const onMove = (e: PointerEvent) => {
                const target = e.target as Node | null
                if (target && (button?.contains(target) || panel()?.contains(target))) {
                  clearCloseTimer()
                  return
                }
                scheduleClose()
              }
              document.addEventListener('mousedown', onDown)
              document.addEventListener('touchstart', onDown)
              if (canHover) {
                document.addEventListener('pointermove', onMove, { passive: true })
                document.documentElement.addEventListener('pointerleave', scheduleClose)
              }
              if (mount && button) observeOverlayAnchor(button, closePicker)
              onCleanup(() => {
                document.removeEventListener('mousedown', onDown)
                document.removeEventListener('touchstart', onDown)
                document.removeEventListener('pointermove', onMove)
                document.documentElement.removeEventListener('pointerleave', scheduleClose)
              })
            })

            createEffect(() => {
              const el = panel()
              if (!open() || !el || !button) return
              const rect = button.getBoundingClientRect()
              const header = document.querySelector('[data-page-header]')
              const limit = header ? header.getBoundingClientRect().bottom : 0
              const height = el.offsetHeight
              const width = Math.min(el.offsetWidth || 228, 228)
              const above = rect.top - height >= limit
              const top = Math.max(8, Math.min(above ? rect.top - height : rect.bottom, Math.max(8, window.innerHeight - height - 8)))
              const origin = mount?.getBoundingClientRect()
              const leftLimit = Math.max(0, origin?.left ?? 0) + 8
              const rightLimit = Math.min(window.innerWidth, origin?.right ?? window.innerWidth) - 8
              const left = Math.max(leftLimit, Math.min(rect.right - width, rightLimit - width))
              setPos(overlayPosition(origin, left, top))
            })

            return (
              <Portal mount={mount}>
                <div
                  ref={setPanel}
                  class={'pointer-events-auto absolute w-fit max-w-picker overflow-hidden rounded-adj-lg glass bg-glass2'}
                  style={pos() ? { top: `${pos()!.top}px`, left: `${pos()!.left}px`, 'z-index': 1100 } : { visibility: 'hidden' }}
                >
                  <div class="grid max-h-picker grid-cols-5 overflow-y-auto p-2" role="menu">
                    <For each={props.reactions}>
                      {(hash) => {
                        const hex = toHex(hash)
                        return (
                          <button
                            type="button"
                            role="menuitem"
                            class={'cursor-pointer rounded-adj-md bg-transparent p-1 hover:bg-reaction'}
                            disabled={props.busy}
                            onClick={(e) => {
                              e.stopPropagation()
                              closePicker()
                              props.onPick(hex)
                            }}
                          >
                            <RetryImage
                              src={(relay) => reactionUrl(relay, hex, props.boardId)}
                              relay={model.relays[props.relayUrl]?.endpoint}
                              alt=""
                              class="size-5"
                            />
                          </button>
                        )
                      }}
                    </For>
                  </div>
                </div>
              </Portal>
            )
          }}
          </Show>
        </>
      )}
    </Show>
  )
}
