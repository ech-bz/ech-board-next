import { onMount, Show } from 'solid-js'
import { useForumModel } from '../bindings/forum'
import { observeSnowfall } from '../effects/snowfall'

export function Snowfall() {
  const model = useForumModel()
  return (
    <Show when={model.preferences.showNewYear || model.preferences.showSnow}>
      <SnowfallLayer decorations={model.preferences.showNewYear} falling={model.preferences.showSnow} />
    </Show>
  )
}

function SnowfallLayer(props: { decorations: boolean; falling: boolean }) {
  let layer!: HTMLDivElement
  onMount(() => observeSnowfall(layer, props))
  return <div ref={layer} data-new-year={props.decorations ? '' : undefined} aria-hidden="true" class="pointer-events-none fixed inset-0 z-[6] [contain:strict]" />
}
