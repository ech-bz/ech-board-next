import { batch, createSignal, getOwner, Index, type Accessor, type JSX } from 'solid-js'
import { render } from 'solid-js/web'
import { MediaStripMeasurements, type StripSize } from '../interactions/mediaStrip'
import type { Post } from '../../model/entities/post'
import { replyLabel, type RefContext } from '../../model/content/posts'
import { postTime, type PostTextLocale } from '../../model/content/postText'
import { mediaTrackVariants } from '../components/PostMedia'
import { thumbnailLayoutWidth } from '../components/MediaBox'

const batchSize = 32

function templateKey(post: Post) {
  if (post.op || !post.locallyVisible || post.locallyHidden || post.hidden || post.role || post.tripText
    || post.flagUrl || post.poll || post.aiText || post.lineCount > 15 || post.bannedScopes.length
    || post.media.some(item => item.meta?.kind.type === 'audio')
    || !post.parts || post.parts.some(part => !('ReplyTo' in part) && (!('Plain' in part) || /https?:\/\//i.test(part.Plain)))) return null
  return JSON.stringify([
    post.relNum !== null, post.postcount !== null, !!(post.parts.length || post.media.length),
    !!post.refs.length, !!post.media.length, post.media.length === 1 && post.hasText, !!post.reactions.length,
  ])
}

function repeatNodes<T>(first: HTMLElement | null, fill: (node: HTMLElement, value: T) => void) {
  const parent = first?.parentElement
  const nodes: HTMLElement[] = []
  parent?.replaceChildren()
  return (values: readonly T[]) => {
    if (!parent || !first) return
    while (nodes.length > values.length) nodes.pop()!.remove()
    values.forEach((value, i) => {
      let node = nodes[i]
      if (!node) {
        node = first.cloneNode(true) as HTMLElement
        parent.append(node)
        nodes.push(node)
      }
      fill(node, value)
    })
  }
}

function createProbe(template: HTMLElement) {
  const row = template.cloneNode(true) as HTMLElement
  const article = row.querySelector('article')!
  const name = article.querySelector('[data-post-name]')!
  const time = article.querySelector('[data-post-time]')!
  const number = article.querySelector('button.post-num')!
  const ordinal = article.querySelector('[data-post-ordinal]')
  const counts = article.querySelector('[data-post-counts]')
  const body = article.querySelector('.post-text')!
  const setRefs = repeatNodes<Post['refs'][number]>(article.querySelector('[data-post-refs] a, [data-post-refs] span'),
    (node, ref) => { node.textContent = `>>${ref.number}` })
  const setReactions = repeatNodes<Post['reactions'][number]>(article.querySelector('[data-post-reactions] button'),
    (node, reaction) => { node.lastChild!.textContent = String(reaction.count) })
  const media = article.querySelector<HTMLElement>('[data-media-row]')
  const setMedia = repeatNodes<Post['media'][number]>(media?.querySelector('[data-media]') ?? null, (node, item) => {
    const width = thumbnailLayoutWidth(item) ?? ''
    if (node.style.getPropertyValue('--nat-w') !== width) node.style.setProperty('--nat-w', width)
  })
  let track = media?.nextElementSibling as HTMLElement | null
  if (media && !track) {
    track = document.createElement('div')
    track.className = mediaTrackVariants()
    media.after(track)
  }
  return {
    row, media, track,
    fill(post: Post, locale: PostTextLocale, context: RefContext) {
      article.id = `post-${post.number}`
      const label = post.name ?? locale.anonymous
      if (name.textContent !== label) name.textContent = label
      time.textContent = postTime(post.createdAt, locale.months)
      number.textContent = String(post.number)
      if (ordinal) ordinal.textContent = String(post.relNum)
      if (counts) counts.textContent = locale.postcount(String(post.postcount), String(post.threadcount ?? ''))
      body.replaceChildren(...post.parts.map(part => {
        if ('Plain' in part) return part.Plain
        if ('ReplyTo' in part) {
          const link = document.createElement('a')
          const suffix = context.replySuffix?.(part.ReplyTo) ?? ''
          link.textContent = `>>${replyLabel(part.ReplyTo, context)}${suffix}`
          if (suffix) link.className = 'font-semibold'
          return link
        }
        return ''
      }))
      setRefs(post.refs)
      setReactions(post.reactions)
      setMedia(post.media)
    },
  }
}

function measureThreadPosts(
  host: HTMLElement, ids: readonly string[], sizes: Map<string, number>,
  getPost: (id: string) => Post | undefined, locale: PostTextLocale, context: (post: Post) => RefContext,
  measureComponents: (ids: readonly string[], visit: (id: string, row: HTMLElement) => void) => void,
  useTemplates: boolean, mediaSizes: WeakMap<Post, StripSize>,
) {
  const groups = new Map<string, Post[]>()
  const full: string[] = []
  for (const id of ids) {
    const post = getPost(id)
    const key = post && useTemplates ? templateKey(post) : null
    if (!post || key === null) { full.push(id); continue }
    const group = groups.get(key)
    if (group) group.push(post)
    else groups.set(key, [post])
  }
  const copies = new Map<string, Post[]>()
  for (const posts of groups.values()) {
    if (posts.length < 4) full.push(...posts.map(post => post.id))
    else {
      full.push(posts[0].id)
      copies.set(posts[0].id, posts)
    }
  }
  const templates = new Map<HTMLElement, Post[]>()
  measureComponents(full, (id, row) => {
    sizes.set(id, row.getBoundingClientRect().height)
    const post = getPost(id)
    if (post?.media.length) {
      const strip = row.querySelector('[data-media-row]')
      if (strip) mediaSizes.set(post, { client: strip.clientWidth, scroll: strip.scrollWidth })
    }
    const group = copies.get(id)
    if (group) templates.set(row.cloneNode(true) as HTMLElement, group)
  })
  try {
    for (const [template, posts] of templates) {
      const overflowByWidths = new Map<string, StripSize>()
      const refContext = context(posts[0])
      const probes = Array.from({ length: Math.min(batchSize, posts.length - 1) }, () => createProbe(template))
      host.replaceChildren(...probes.map(probe => probe.row))
      for (let start = 1; start < posts.length; start += batchSize) {
        const batch = posts.slice(start, start + batchSize)
        batch.forEach((post, i) => probes[i].fill(post, locale, refContext))
        const overflow = batch.map((post, i) => {
          const media = probes[i].media
          if (!media) return false
          const key = post.media.map(thumbnailLayoutWidth).join(',')
          let size = overflowByWidths.get(key)
          if (!size) {
            size = { client: media.clientWidth, scroll: media.scrollWidth }
            overflowByWidths.set(key, size)
          }
          mediaSizes.set(post, size)
          return size.scroll > size.client
        })
        batch.forEach((_, i) => {
          const track = probes[i].track
          if (track && track.hidden === overflow[i]) track.hidden = !overflow[i]
        })
        batch.forEach((post, i) => sizes.set(post.id, probes[i].row.getBoundingClientRect().height))
      }
    }
  } finally { host.replaceChildren() }
}

export function createThreadPostMeasurer(options: {
  getPost: (id: string) => Post | undefined
  locale: Accessor<PostTextLocale>
  context: (post: Post, locale: PostTextLocale) => RefContext
  renderPost: (id: Accessor<string>) => JSX.Element
  mediaSizes: WeakMap<Post, StripSize>
  canUseTemplates: Accessor<boolean>
}) {
  const owner = getOwner()
  function measureComponents(host: HTMLElement, ids: readonly string[], visit: (id: string, row: HTMLElement) => void) {
    const [group, setGroup] = createSignal<readonly string[]>([])
    const mediaStrips = new Set<() => void>()
    const dispose = render(() => (
      <MediaStripMeasurements.Provider value={mediaStrips}>
        <Index each={group()}>{id => <div class="flow-root">{options.renderPost(id)}</div>}</Index>
      </MediaStripMeasurements.Provider>
    ), host, undefined, { owner })
    try {
      for (let start = 0; start < ids.length; start += batchSize) {
        const groupIds = ids.slice(start, start + batchSize)
        setGroup(groupIds)
        batch(() => { for (const sync of mediaStrips) sync() })
        for (let i = 0; i < groupIds.length; i++) visit(groupIds[i], host.children[i] as HTMLElement)
      }
    } finally {
      dispose()
    }
  }

  return (host: HTMLElement, ids: readonly string[], sizes: Map<string, number>) => {
    const locale = options.locale()
    measureThreadPosts(host, ids, sizes, options.getPost, locale, post => options.context(post, locale),
      (group, visit) => measureComponents(host, group, visit), options.canUseTemplates(), options.mediaSizes)
  }
}
