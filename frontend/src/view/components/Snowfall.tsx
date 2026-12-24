import { onMount, Show } from 'solid-js'
import { useForumModel } from '../bindings/forum'
import { observeSnowfall } from '../effects/snowfall'

export function Snowfall() {
  const model = useForumModel()
  return <Show when={model.preferences.showSnow}><SnowfallLayer /></Show>
}

function SnowfallLayer() {
  let layer!: HTMLDivElement
  onMount(() => observeSnowfall(layer))
  return <div ref={layer} data-snowfall="" aria-hidden="true" class="pointer-events-none fixed inset-0 z-[6] [contain:strict]" />
}
