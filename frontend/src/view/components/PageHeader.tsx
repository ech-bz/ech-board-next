import { cva } from 'class-variance-authority'
import { createMemo, Show, type JSX } from 'solid-js'
import { ChevronLeftIcon } from '../icons/ChevronLeftIcon'
import { Capsule } from './Capsule'
import { IconButton } from './IconButton'

const headerVariants = cva('glass-fade sticky top-0 z-nav flex min-h-header-mobile items-stretch gap-2 px-3 pb-2.5 pt-[calc(12px+env(safe-area-inset-top,0px))]')
const headerTitleVariants = cva('w-full min-w-0 ellipsis text-center text-xl font-semibold leading-none')
const headerSubVariants = cva('w-full min-w-0 ellipsis overflow-y-visible text-center text-sm text-secondary leading-none')
const backBtnVariants = cva('text-4xl leading-none')
const titleActionVariants = cva('absolute inset-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2')

export function PageHeader(props: {
  title: JSX.Element
  subtitle?: JSX.Element
  titleAction?: { label: string; onClick: () => void }
  onBack?: () => void
  trailing?: JSX.Element
  details?: JSX.Element
  below?: JSX.Element
}) {
  const details = createMemo(() => props.details)
  return (
    <div data-page-header="" class={headerVariants()} classList={{ 'flex-wrap': !!details() }}>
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
        <Show when={props.titleAction}>
          {(action) => (
            <button type="button" class={titleActionVariants()} aria-label={action().label} aria-haspopup="dialog" onClick={() => action().onClick()} />
          )}
        </Show>
      </Capsule>
      {props.trailing}
      {details()}
      {props.below}
    </div>
  )
}
