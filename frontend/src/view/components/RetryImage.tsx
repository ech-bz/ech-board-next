import { createSignal, Show, splitProps, type JSX } from 'solid-js'
import type { RelayEndpoint } from '../../model/content/url'
import { createMediaRetry } from '../effects/mediaRetry'

type Props = Omit<JSX.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> & {
  src: (relay: RelayEndpoint) => string
  relay: RelayEndpoint
  loadingPlaceholder?: JSX.Element
  stopOnNotFound?: boolean
  onFinalError?: (element: HTMLImageElement) => void
}

export function RetryImage(props: Props) {
  const [local, rest] = splitProps(props, ['src', 'relay', 'loadingPlaceholder', 'stopOnNotFound', 'onFinalError', 'ref', 'classList'])
  const [loadedUrl, setLoadedUrl] = createSignal<string>()
  let element: HTMLImageElement | undefined
  const source = () => local.src(local.relay)
  const media = createMediaRetry(source, local.relay, () => element, {
    stopOnNotFound: () => local.stopOnNotFound,
    onFinalError: () => { if (element) local.onFinalError?.(element) },
  })
  const ref = (node: HTMLImageElement) => {
    element = node
    ;(local.ref as ((node: HTMLImageElement) => void) | undefined)?.(node)
  }
  const onLoad: JSX.EventHandler<HTMLImageElement, Event> = ({ currentTarget }) => {
    if (currentTarget.currentSrc === currentTarget.src && currentTarget.naturalWidth > 0) {
      setLoadedUrl(media.url())
    }
    media.onLoad()
  }
  const waiting = () => loadedUrl() !== media.url() && local.loadingPlaceholder !== undefined
  return (
    <>
      <Show when={waiting()}>{local.loadingPlaceholder}</Show>
      <img
        {...rest}
        ref={ref}
        classList={waiting() ? { ...local.classList, invisible: true } : local.classList ?? {}}
        src={media.url()}
        onLoad={onLoad}
        onError={() => {
          setLoadedUrl(undefined)
          void media.retry()
        }}
      />
    </>
  )
}
