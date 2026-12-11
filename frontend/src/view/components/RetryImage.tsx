import { splitProps, type JSX } from 'solid-js'
import type { RelayEndpoint } from '../../model/content/url'
import { createMediaRetry } from '../effects/mediaRetry'

type Props = Omit<JSX.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> & {
  src: (relay: RelayEndpoint) => string
  relay: RelayEndpoint
  onFinalError?: (element: HTMLImageElement) => void
}

export function RetryImage(props: Props) {
  const [local, rest] = splitProps(props, ['src', 'relay', 'onFinalError', 'ref'])
  let element: HTMLImageElement | undefined
  const source = () => local.src(local.relay)
  const media = createMediaRetry(source, local.relay, () => element)
  const ref = (node: HTMLImageElement) => {
    element = node
    ;(local.ref as ((node: HTMLImageElement) => void) | undefined)?.(node)
  }
  const onError: JSX.EventHandler<HTMLImageElement, Event> = () => {
    void media.retry().then((retried) => {
      if (!retried && element) local.onFinalError?.(element)
    })
  }
  return <img {...rest} ref={ref} src={media.url()} onLoad={media.onLoad} onError={onError} />
}
