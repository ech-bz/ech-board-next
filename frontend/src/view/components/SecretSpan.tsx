import { cva } from 'class-variance-authority'
import { Show, type JSX } from 'solid-js'
import type { PostPart } from '../../model/content/postPart'
import { secretKey, type SecretContent } from '../../model/content/secrets'
import { useForumController, useForumModel } from '../bindings/forum'
import { useErrors } from '../errors'
import { useI18n } from '../i18n'

const secretSpanVariants = cva('cursor-pointer font-mono', {
  variants: {
    quote: { true: 'text-quote', false: 'text-accent' },
  },
  defaultVariants: { quote: false },
})

export function SecretSpan(props: {
  secret: SecretContent
  forumId: string
  author: string | null
  quote?: boolean
  parts: PostPart[] | null
  placeholder: JSX.Element
  renderNested: (parts: PostPart[]) => JSX.Element
}) {
  const { t } = useI18n()
  const { reportError } = useErrors()
  const controller = useForumController()
  const model = useForumModel()
  const state = () => props.author === null ? undefined : model.resources.secrets[secretKey(props.forumId, props.author, props.secret)]
  const reveal = async () => {
    if (props.author === null) return
    await controller.revealSecret(props.forumId, props.author, props.secret)
    if (state()?.error) reportError(t('post.secretDecryptFailed'))
  }
  return (
    <Show when={props.parts} fallback={<span class={secretSpanVariants({ quote: !!props.quote })} onClick={() => void reveal()}>{props.placeholder}</span>}>
      {(parts) => props.renderNested(parts())}
    </Show>
  )
}
