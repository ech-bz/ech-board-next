import { cva } from 'class-variance-authority'
import { createMemo, type JSX } from 'solid-js'
import { toHex } from '../../model/content/hex'
import type { PostPart as PostPartInput } from '../../model/content/postPart'
import { replyLabel } from '../../model/content/posts'
import { forumKey } from '../../model/selectors/forum'
import { useForumController, useForumModel, useForumQueries } from '../bindings/forum'
import { useI18n } from '../i18n'

import { useNav } from '../nav'
import { useRoutes, type Route } from '../route'
import { scrollToPost } from '../effects/scroll'
import { Fold } from './Fold'
import { PostRefLink } from './preview/PostRefLink'
import { SecretSpan } from './SecretSpan'

const URL_RE = /https?:\/\/[^\s<>"')\]}]+/g
const URL_TRAIL = /[.,;:!?]+$/

function isExternal(url: string): boolean {
  try {
    return new URL(url, window.location.href).host !== window.location.host
  } catch {
    return true
  }
}

function renderLinks(text: string, out: JSX.Element[]) {
  let last = 0
  URL_RE.lastIndex = 0
  for (let m = URL_RE.exec(text); m !== null; m = URL_RE.exec(text)) {
    const url = m[0].replace(URL_TRAIL, '')
    const suffix = m[0].slice(url.length)
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(
      <a href={url} {...(isExternal(url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {url}
      </a>,
    )
    if (suffix) out.push(suffix)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
}

const COMMANDS = new Set(['@art', '@ai'])
const SEPARATORS_RE = /([ \t\n\r\f\v]+)/

function renderTextWithLinks(text: string): JSX.Element[] {
  const out: JSX.Element[] = []
  for (const chunk of text.split(SEPARATORS_RE)) {
    if (COMMANDS.has(chunk)) out.push(<span class={'text-quote'}>{chunk}</span>)
    else renderLinks(chunk, out)
  }
  return out
}

function trimPlain(part: PostPartInput, re: RegExp): PostPartInput {
  return 'Plain' in part ? { Plain: part.Plain.replace(re, '') } : part
}

function trimFoldEdges(parts: PostPartInput[]): PostPartInput[] {
  if (!parts.length) return parts
  const out = parts.slice()
  out[0] = trimPlain(out[0], /^\n+/)
  out[out.length - 1] = trimPlain(out[out.length - 1], /\n+$/)
  return out
}

function isReplyRefLine(line: string): boolean {
  if (!line.startsWith('>>')) return false
  let i = 2
  while (i < line.length && /[A-Za-z0-9/:._-]/.test(line[i])) i++
  let raw = line.slice(2, i)
  while (raw.length > 0 && !/[A-Za-z0-9]/.test(raw[raw.length - 1])) raw = raw.slice(0, -1)
  const parts = raw.split('/')
  if (parts.length > 1 && parts[0] === '') parts.shift()
  if (parts.length < 1 || parts.length > 3) return false
  return /^\d+$/.test(parts[parts.length - 1])
}

interface RenderOpts {
  resolvePost: ReturnType<typeof useForumController>['resolvePost']
  postId: ReturnType<typeof useForumQueries>['postId']
  threadPath: ReturnType<typeof useRoutes>['threadPath']
  resolveRelayUrl: (root: string) => string | null
  forumHost: (forum: string) => string | null
  author: string | null
  hasPost: (id: string) => boolean
  mineOf: (id: string, root: string) => boolean
  t: ReturnType<typeof useI18n>['t']
  relayUrl: string
  navigate: (route: Route) => void
  forumIdHex: string
  slug: string
  threadNum?: number
}

interface LineState {
  quote: boolean
  start: boolean
}

interface RenderResult {
  nodes: JSX.Element[]
  line: LineState
}

type RenderNested = (parts: PostPartInput[], line: LineState) => RenderResult

function nest(children: PostPartInput[], line: LineState, opts: RenderOpts, renderNested: RenderNested, element: (nodes: JSX.Element[]) => JSX.Element): RenderResult {
  const inner = renderParts(children, opts, renderNested, line)
  return { nodes: [element(inner.nodes)], line: inner.line }
}

function renderPart(p: PostPartInput, opts: RenderOpts, renderNested: RenderNested, line: LineState): RenderResult {
  if ('Plain' in p) {
    let quote = line.quote
    let start = line.start
    const nodes: JSX.Element[] = []
    p.Plain.split('\n').forEach((text, index) => {
      if (index > 0) {
        nodes.push('\n')
        quote = false
        start = true
      }
      if (start) quote = text.startsWith('>') && !isReplyRefLine(text)
      if (text.length > 0) start = false
      nodes.push(quote && text.length > 0 ? <span class={'text-quote'}>{renderTextWithLinks(text)}</span> : renderTextWithLinks(text))
    })
    return { nodes: [<span>{nodes}</span>], line: { quote, start } }
  }
  if ('Bold' in p) return nest(p.Bold, line, opts, renderNested, (nodes) => <b>{nodes}</b>)
  if ('Italic' in p) return nest(p.Italic, line, opts, renderNested, (nodes) => <i>{nodes}</i>)
  if ('Code' in p) {
    const element = <pre class={'inline whitespace-pre-wrap break-words rounded-sm bg-panel2 px-1.5 py-0.5 font-mono'}>{p.Code.replace(/^\n+/, '').replace(/\n+$/, '')}</pre>
    return { nodes: [line.quote ? <span class={'text-quote'}>{element}</span> : element], line: { quote: line.quote, start: false } }
  }
  if ('Underline' in p) return nest(p.Underline, line, opts, renderNested, (nodes) => <u>{nodes}</u>)
  if ('Overline' in p) return nest(p.Overline, line, opts, renderNested, (nodes) => <span class={'overline'}>{nodes}</span>)
  if ('Spoiler' in p) return nest(p.Spoiler, line, opts, renderNested, (nodes) => <span class={'post-spoiler'}>{nodes}</span>)
  if ('Strike' in p) return nest(p.Strike, line, opts, renderNested, (nodes) => <s>{nodes}</s>)
  if ('Sup' in p) return nest(p.Sup, line, opts, renderNested, (nodes) => <sup>{nodes}</sup>)
  if ('Sub' in p) return nest(p.Sub, line, opts, renderNested, (nodes) => <sub>{nodes}</sub>)
  if ('Fold' in p) {
    return { nodes: [<Fold title={p.Fold.title}>{renderParts(trimFoldEdges(p.Fold.children), opts, renderNested, { quote: false, start: true }).nodes}</Fold>], line: { quote: false, start: true } }
  }
  if ('ReplyTo' in p) {
    const num = p.ReplyTo.post
    const targetForumId = toHex(p.ReplyTo.forum).replace(/^0x/, '')
    const quotedId = () => opts.postId(p.ReplyTo.board, num, targetForumId)
    const mine = () => {
      const id = quotedId()
      return !!id && opts.hasPost(id) && opts.mineOf(id, targetForumId)
    }
    const label = () => {
      const text = `>>${replyLabel(p.ReplyTo, { forumId: opts.forumIdHex, board: opts.slug, forumHost: opts.forumHost })}`
      return mine() ? `${text} ${opts.t('post.you')}` : text
    }
    const localHref = () => {
      if (targetForumId !== opts.forumIdHex || p.ReplyTo.board !== opts.slug) return null
      const postId = opts.postId(p.ReplyTo.board, num, targetForumId)
      if (!postId || !opts.hasPost(postId)) return null
      return opts.slug && opts.threadNum != null ? opts.threadPath(opts.forumIdHex, opts.slug, opts.threadNum, num) : `#post-${num}`
    }
    const target = () => ({
      board: p.ReplyTo.board,
      number: num,
      forumId: targetForumId,
      relayUrl: targetForumId === opts.forumIdHex ? opts.relayUrl : opts.resolveRelayUrl(targetForumId) ?? undefined,
    })
    const element = (
      <PostRefLink
        class={mine() ? 'cursor-pointer font-semibold text-accent' : 'cursor-pointer text-accent'}
        href={localHref() ?? undefined}
        label={label()}
        target={target()}
        onClick={(e) => {
          e.preventDefault()
          if (localHref() === null) {
            void (async () => {
              try {
                const relay = targetForumId === opts.forumIdHex ? opts.relayUrl : opts.resolveRelayUrl(targetForumId) ?? opts.relayUrl
                const data = await opts.resolvePost(relay, p.ReplyTo.board, num)
                const slug = data.board.slug
                const threadNum = data.thread.number
                opts.navigate({ page: 'thread', forumId: targetForumId, slug, threadNum, postNum: num })
              } catch {
                return
              }
            })()
            return
          }
          if (opts.slug != null && opts.threadNum != null) opts.navigate({ page: 'thread', forumId: opts.forumIdHex, slug: opts.slug, threadNum: opts.threadNum, postNum: num })
          else scrollToPost(num)
        }}
      />
    )
    return { nodes: [element], line: { quote: line.quote, start: false } }
  }
  if ('Secret' in p) {
    const element = (
      <SecretSpan
        secret={p.Secret}
        author={opts.author}
        forumId={opts.forumIdHex}
        quote={line.quote}
        renderNested={(parts) => renderNested(parts, { quote: line.quote, start: line.start }).nodes}
      />
    )
    return { nodes: [element], line: { quote: line.quote, start: false } }
  }
  return { nodes: [], line }
}

function renderLink(p: Extract<PostPartInput, { Link: unknown }>, opts: RenderOpts, renderNested: RenderNested): JSX.Element {
  return (
    <a class={'link-card inline-flex h-linkcard w-linkcard cursor-pointer items-center justify-center overflow-hidden break-words rounded-sm bg-panel2 p-1.5 text-center font-semibold text-accent hover:bg-hover'} href={p.Link.url} {...(isExternal(p.Link.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {renderNested(p.Link.children, { quote: false, start: true }).nodes}
    </a>
  )
}

function renderParts(parts: PostPartInput[], opts: RenderOpts, renderNested: RenderNested, line: LineState): RenderResult {
  const out: JSX.Element[] = []
  let state = line
  let i = 0
  while (i < parts.length) {
    const p = parts[i]
    if ('Link' in p) {
      let j = i + 1
      while (j < parts.length) {
        const q = parts[j]
        if ('Link' in q || ('Plain' in q && /^\r?\n$/.test(q.Plain))) j++
        else break
      }
      const prev = i > 0 ? parts[i - 1] : null
      const next = j < parts.length ? parts[j] : null
      const breakBefore = i > 0 && !(prev && 'Plain' in prev && /[\r\n]+$/.test(prev.Plain))
      const breakAfter = j < parts.length && !(next && 'Plain' in next && /^[\r\n]+/.test(next.Plain))
      if (breakBefore) {
        out.push('\n')
        state = { quote: false, start: true }
      }
      out.push(
        <span class={'inline-flex flex-wrap gap-1.5'}>
          {parts
            .slice(i, j)
            .filter((l): l is Extract<PostPartInput, { Link: unknown }> => 'Link' in l)
            .map((l) => renderLink(l, opts, renderNested))}
        </span>,
      )
      state = { quote: state.quote, start: false }
      if (breakAfter) {
        out.push('\n')
        state = { quote: false, start: true }
      }
      i = j
    } else {
      const rendered = renderPart(p, opts, renderNested, state)
      out.push(rendered.nodes)
      state = rendered.line
      i++
    }
  }
  return { nodes: out, line: state }
}

export function PostContent(props: {
  parts: PostPartInput[]
  author: string | null
  hasPost: (id: string) => boolean
  relayUrl: string
  forumId: string
  slug: string
  threadNum?: number
}) {
  const nav = useNav()
  const { threadPath } = useRoutes()
  const { t } = useI18n()
  const controller = useForumController()
  const read = useForumQueries()
  const model = useForumModel()
  const forumHost = (forum: string) => {
    const entry = model.navigation.forums.find((value) => forumKey(value.forumId) === forum)
    return entry ? new URL(entry.relayUrl).host : null
  }
  const inputs = createMemo(
    () => ({
      parts: props.parts,
      author: props.author,
      hasPost: props.hasPost,
      relayUrl: props.relayUrl,
      forumId: props.forumId,
      slug: props.slug,
      threadNum: props.threadNum,
    }),
    undefined,
    {
      equals: (a, b) =>
        a.parts === b.parts &&
        a.hasPost === b.hasPost &&
        a.author === b.author &&
        a.relayUrl === b.relayUrl &&
        a.forumId === b.forumId &&
        a.slug === b.slug &&
        a.threadNum === b.threadNum,
    },
  )
  const content = createMemo(() => {
    const current = inputs()
    const opts: RenderOpts = {
      resolvePost: controller.resolvePost,
      postId: read.postId,
      threadPath,
      author: current.author,
      resolveRelayUrl: read.relayUrl,
      forumHost,
      hasPost: current.hasPost,
      mineOf: (id, root) => read.get(id, root)?.mine === true,
      t,
      relayUrl: current.relayUrl,
      navigate: nav.navigate,
      forumIdHex: current.forumId,
      slug: current.slug,
      threadNum: current.threadNum,
    }
    const renderNested: RenderNested = (parts, line) => renderParts(parts, opts, renderNested, line)
    return renderParts(current.parts, opts, renderNested, { quote: false, start: true }).nodes
  })
  return <>{content()}</>
}
