import type { JSX } from 'solid-js'
import { render } from 'solid-js/web'
import { toHex } from '../model/content/hex'
import type { PostPart } from '../model/content/postPart'
import { mediaText, postText, type PostTextLocale } from '../model/content/postText'
import { replyLabel, type RefContext } from '../model/content/posts'
import type { MediaInfo } from '../model/entities/media'
import type { Post } from '../model/entities/post'
import type { Thread } from '../model/entities/thread'
import { forumKey } from '../model/selectors/forum'
import { useForumQueries } from './bindings/forum'
import { useErrors } from './errors'
import { useI18n } from './i18n'
import { useRoutes } from './route'

const css = `
  :root { color-scheme: light dark; font: 16px/1.45 system-ui, sans-serif; }
  body { margin: 0 auto; max-width: 72rem; padding: 1rem; overflow-wrap: anywhere; }
  article { border: 1px solid GrayText; border-radius: .5rem; margin-block: .5rem; padding: .75rem; }
  article header, footer { font-size: .875rem; }
  article:target { outline: 2px solid LinkText; }
  article > * + * { margin-block-start: .5rem; }
  .post-text { white-space: pre-wrap; }
  .attachments { display: flex; flex-wrap: wrap; align-items: start; gap: .75rem; }
  .attachments img { display: block; max-width: 100%; max-height: 12rem; }
  .spoiler { background: GrayText; color: transparent; }
  .spoiler:is(:hover, :focus-within) { background: transparent; color: inherit; }
  .spoiler:not(:hover, :focus-within) a { color: inherit; }
  details > summary { cursor: pointer; }
`

function webUrl(value: string | undefined) {
  if (!value) return undefined
  try {
    const url = new URL(value, window.location.href)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch { }
}

type PostHref = (forum: string, board: string, number: number, threadNumber?: number) => string | undefined

function renderParts(parts: readonly PostPart[], context: RefContext, postHref: PostHref, links = true): JSX.Element {
  const nested = (children: PostPart[]) => renderParts(children, context, postHref, links)
  return parts.map((part) => {
    if ('Plain' in part) {
      if (!links) return part.Plain
      return part.Plain.split(/(https?:\/\/[^\s<>"')\]}]+)/g).map((text, index) => {
        if (index % 2 === 0) return text
        const url = text.replace(/[.,;:!?]+$/, '')
        return <><a href={webUrl(url)}>{url}</a>{text.slice(url.length)}</>
      })
    }
    if ('Bold' in part) return <b>{nested(part.Bold)}</b>
    if ('Italic' in part) return <i>{nested(part.Italic)}</i>
    if ('Code' in part) return <code>{part.Code}</code>
    if ('Underline' in part) return <u>{nested(part.Underline)}</u>
    if ('Overline' in part) return <span style="text-decoration:overline">{nested(part.Overline)}</span>
    if ('Spoiler' in part) return <span class="spoiler" tabindex="0">{nested(part.Spoiler)}</span>
    if ('Strike' in part) return <s>{nested(part.Strike)}</s>
    if ('Sup' in part) return <sup>{nested(part.Sup)}</sup>
    if ('Sub' in part) return <sub>{nested(part.Sub)}</sub>
    if ('Fold' in part) return <details open><summary>{part.Fold.title}</summary>{nested(part.Fold.children)}</details>
    if ('Link' in part) {
      const href = links && webUrl(part.Link.url)
      const label = renderParts(part.Link.children, context, postHref, false)
      return href ? <a href={href}>{label}</a> : label
    }
    if ('ReplyTo' in part) {
      const reply = part.ReplyTo
      const href = links && postHref(toHex(reply.forum), reply.board, reply.post)
      const label = `>>${replyLabel(reply, context)}`
      return href ? <a href={href}>{label}</a> : label
    }
    return context.secretPlaceholder
  })
}

function Attachment(props: { media: MediaInfo; locale: PostTextLocale }) {
  const { media, locale } = props
  const href = webUrl(media.fullUrl)
  if (media.banned || !media.meta || !href) {
    return <img loading="lazy" src={webUrl('/static/banned_media.png')} alt="" />
  }
  const label = mediaText(media, locale.audio)
  const kind = media.meta.kind.type
  const thumbnail = kind === 'image' || kind === 'video' ? webUrl(media.thumbUrl) : undefined
  const description = [label.audioTitle, label.audioArtist, label.format, label.size].filter(Boolean).join(' | ')
  return <a href={href}>{thumbnail && <img loading="lazy" decoding="async" src={thumbnail} alt="" />}{description}</a>
}

function ArchivedPost(props: { post: Post; context: RefContext; locale: PostTextLocale; postHref: PostHref }) {
  const { post, context, locale, postHref } = props
  const text = postText(post, locale, true)
  const anchor = `post-${post.number}`
  const metadata = [text.role, text.name, text.trip, text.time, text.status].map(span => span.value).filter(Boolean).join(' | ')
  return (
    <article id={anchor}>
      <header><a href={`#${anchor}`}>{text.number.value}</a>{' '}{metadata}</header>
      {!post.locallyHidden && <>
        {post.media.length > 0 && <div class="attachments">
          {post.media.map(media => <Attachment media={media} locale={locale} />)}
        </div>}
        {post.hasText && <div class="post-text">{renderParts(post.parts, context, postHref)}</div>}
        {post.aiText && <div class="post-text"><b>{text.aiLabel.value}</b>{' '}{renderParts(post.aiParts, context, postHref)}</div>}
        {text.poll && <div>
          <strong>{text.poll.title.value}</strong>
          <ul>{text.poll.choices.map(choice => <li>{choice.label.value} | {choice.percent.value} | {choice.count.value}</li>)}</ul>
          {text.poll.total.value}
        </div>}
        {post.refs.length > 0 && <footer>{post.refs.map(ref => (
          <><a href={postHref(ref.forumId ?? context.forumId, ref.board, ref.number, ref.threadNumber)}>{`>>${ref.number}`}</a>{' '}</>
        ))}</footer>}
      </>}
    </article>
  )
}

export function useThreadHtml() {
  const read = useForumQueries()
  const { threadPath } = useRoutes()
  const { lang, t, showDeleted, postTextLocale } = useI18n()
  const { reportError } = useErrors()

  return (forumId: string, thread: Thread) => {
    const tab = window.open('', '_blank')
    if (!tab) return
    tab.opener = null
    try {
      const forum = forumKey(forumId)
      const posts = read.postsOf(showDeleted())
        .map(id => read.get(id, forum))
        .filter((post): post is Post => !!post && post.locallyVisible && post.threadId === thread.id)
      const numbers = new Set(posts.map(post => post.number))
      const postHref: PostHref = (targetForum, board, number, threadNumber) => {
        if (forumKey(targetForum) === forum && board === thread.board && numbers.has(number)) return `#post-${number}`
        const id = read.postId(board, number, targetForum)
        const target = threadNumber ?? (id ? read.get(id, targetForum)?.threadNumber : undefined)
        return target == null ? undefined : webUrl(threadPath(targetForum, board, target, number))
      }
      const title = `/${thread.board}/ | ${thread.title || `#${thread.number}`}`
      const archive = document.implementation.createHTMLDocument(title)
      archive.documentElement.lang = lang()
      archive.head.prepend(
        <meta charset="utf-8" /> as HTMLMetaElement,
        <meta name="viewport" content="width=device-width, initial-scale=1" /> as HTMLMetaElement,
        <meta name="referrer" content="no-referrer" /> as HTMLMetaElement,
        <meta http-equiv="content-security-policy" content="default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; base-uri 'none'" /> as HTMLMetaElement,
      )
      archive.head.append(<style>{css}</style> as HTMLStyleElement)
      const locale = postTextLocale()
      const filename = `${thread.board}-${thread.number}.html`
      const dispose = render(() => (
        <main id="top">
          <h1>{title}</h1>
          <a href={webUrl(threadPath(forum, thread.board, thread.number))}>{t('thread.open')}</a>
          {' | '}
          <a href="#top" download={filename}>{t('thread.downloadHtml')}</a>
          {posts.map(post => <ArchivedPost post={post} context={read.postRefContext(forum, post, locale)} locale={locale} postHref={postHref} />)}
        </main>
      ), archive.body)
      const file = new File([`<!doctype html>\n${archive.documentElement.outerHTML}`], filename, { type: 'text/html;charset=utf-8' })
      dispose()
      tab.location.replace(URL.createObjectURL(file))
    } catch (error) {
      tab.close()
      reportError(error)
    }
  }
}
