import { cva } from 'class-variance-authority'
import { Show, type JSX } from 'solid-js'
import { ChevronLeftIcon } from '../icons/ChevronLeftIcon'
import { Capsule } from './Capsule'
import { IconButton } from './IconButton'

const headerVariants = cva('sticky top-0 z-nav')
const headerRowVariants = cva('glass-fade z-10 flex min-h-header-mobile items-stretch gap-2 px-3 pb-2.5 pt-[calc(12px+env(safe-area-inset-top,0px))]')
const detailsVariants = cva('flex flex-wrap gap-2 px-3 pt-1 pb-2.5')
const headerTitleVariants = cva('w-full min-w-0 ellipsis text-center text-xl font-semibold leading-none')
const headerSubVariants = cva('w-full min-w-0 ellipsis overflow-y-visible text-center text-sm text-secondary leading-none')
const backBtnVariants = cva('text-4xl leading-none')

export function PageHeader(props: {
  title: JSX.Element
  subtitle?: JSX.Element
  onBack?: () => void
  trailing?: JSX.Element
  details?: JSX.Element
  below?: JSX.Element
}) {
  return (
    <div data-page-header="" class={headerVariants()}>
      <div class={headerRowVariants()}>
        <Show when={props.onBack}>
          {(onBack) => (
            <IconButton size="lg" variant="glass" class={backBtnVariants()} onClick={() => onBack()()}>
              <ChevronLeftIcon width={24} height={24} />
            </IconButton>
          )}
        </Show>
        <Capsule class="relative flex-1 min-w-0 flex-col gap-0.5 px-3">
          <h1 class={headerTitleVariants()}>{props.title}</h1>
          <Show when={props.subtitle}>
            <div class={headerSubVariants()}>{props.subtitle}</div>
          </Show>
        </Capsule>
        {props.trailing}
        <span class="winter-garland winter-garland--below" aria-hidden="true" />
      </div>
      <Show when={props.details}>
        {(details) => <div class={detailsVariants()}>{details()}</div>}
      </Show>
      {props.below}
    </div>
  )
}
