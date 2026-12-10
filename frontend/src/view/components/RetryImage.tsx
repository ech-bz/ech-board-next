import { splitProps, type JSX } from 'solid-js'
import { createMediaRetry } from '../effects/mediaRetry'

type Props = Omit<JSX.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> & {
  src: string | undefined
  onFinalError?: (event: Event) => void
}

export function RetryImage(props: Props) {
  const [local, rest] = splitProps(props, ['src', 'onFinalError'])
  const media = createMediaRetry(() => local.src)
  const onError: JSX.EventHandler<HTMLImageElement, Event> = (event) => {
    void media.retry().then((retried) => {
      if (!retried) local.onFinalError?.(event)
    })
  }
  return <img {...rest} src={media.url()} onLoad={media.onLoad} onError={onError} />
}
