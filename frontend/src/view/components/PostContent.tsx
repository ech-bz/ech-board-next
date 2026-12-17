import { cva } from 'class-variance-authority'
import { createMemo, type JSX } from 'solid-js'
import { toHex } from '../../model/content/hex'
import type { PostPart as PostPartInput } from '../../model/content/postPart'
import { postPartText, type RefContext } from '../../model/content/posts'
import type { ThreadSearchMatch } from '../../model/selectors/queries'
import { useForumController, useForumQueries } from '../bindings/forum'

import { useNav } from '../nav'
import { useRoutes, type Route } from '../route'
import { scrollToPost } from '../effects/scroll'
import { Fold } from './Fold'
import { PostLink } from './preview/PostLink'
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

type RenderText = (text: string, offset?: number) => JSX.Element

function advance(offset: number | undefined, length: number) {
  return offset === undefined ? undefined : offset + length
}

function renderLinks(text: string, out: JSX.Element[], render: RenderText, offset?: number) {
  let last = 0
  URL_RE.lastIndex = 0
  for (let m = URL_RE.exec(text); m !== null; m = URL_RE.exec(text)) {
    const url = m[0].replace(URL_TRAIL, '')
    const suffix = m[0].slice(url.length)
    if (m.index > last) out.push(render(text.slice(last, m.index), advance(offset, last)))
    const label = render(url, advance(offset, m.index))
    out.push(
      <PostLink href={url} {...(isExternal(url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {label}
      </PostLink>,
    )
    if (suffix) out.push(render(suffix, advance(offset, m.index + url.length)))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(render(text.slice(last), advance(offset, last)))
}

const COMMANDS = new Set(['@art', '@ai', '@agi'])
const SEPARATORS_RE = /([ \t\n\r\f\v]+)/

function renderTextWithLinks(text: string, render: RenderText, offset?: number): JSX.Element[] {
  if (!text.includes('@') && !/https?:\/\//i.test(text)) return [render(text, offset)]
  const out: JSX.Element[] = []
  for (const chunk of text.split(SEPARATORS_RE)) {
    if (COMMANDS.has(chunk)) {
      const label = render(chunk, offset)
      out.push(<span class={'text-quote'}>{label}</span>)
    } else renderLinks(chunk, out, render, offset)
    offset = advance(offset, chunk.length)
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
  refContext: RefContext
  renderText: RenderText
  activeMatch: () => ThreadSearchMatch | undefined
  author: string | null
  hasPost: (id: string) => boolean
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

type RenderNested = (parts: PostPartInput[], line: LineState, offset?: number) => RenderResult

function nest(children: PostPartInput[], line: LineState, renderNested: RenderNested, offset: number | undefined, element: (nodes: JSX.Element[]) => JSX.Element): RenderResult {
  const inner = renderNested(children, line, offset)
  return { nodes: [element(inner.nodes)], line: inner.line }
}

function renderPart(p: PostPartInput, opts: RenderOpts, renderNested: RenderNested, line: LineState, offset?: number): RenderResult {
  const render = opts.renderText
  if ('Plain' in p) {
    let quote = line.quote
    let start = line.start
    const nodes: JSX.Element[] = []
    p.Plain.split('\n').forEach((text, index) => {
      if (index > 0) {
        nodes.push('\n')
        offset = advance(offset, 1)
        quote = false
        start = true
      }
      if (start) quote = text.startsWith('>') && !isReplyRefLine(text)
      if (text.length > 0) start = false
      const content = renderTextWithLinks(text, render, offset)
      nodes.push(quote && text.length > 0 ? <span class={'text-quote'}>{content}</span> : content)
      offset = advance(offset, text.length)
    })
    return { nodes: [<span>{nodes}</span>], line: { quote, start } }
  }
  if ('Bold' in p) return nest(p.Bold, line, renderNested, offset, (nodes) => <b>{nodes}</b>)
  if ('Italic' in p) return nest(p.Italic, line, renderNested, offset, (nodes) => <i>{nodes}</i>)
  if ('Code' in p) {
    const leading = p.Code.match(/^\n+/)?.[0].length ?? 0
    const content = render(p.Code.slice(leading).replace(/\n+$/, ''), advance(offset, leading))
    const element = <pre class={'inline whitespace-pre-wrap break-words rounded-adj-sm bg-panel2 px-1.5 py-0.5 font-mono'}>{content}</pre>
    return { nodes: [line.quote ? <span class={'text-quote'}>{element}</span> : element], line: { quote: line.quote, start: false } }
  }
  if ('Underline' in p) return nest(p.Underline, line, renderNested, offset, (nodes) => <u>{nodes}</u>)
  if ('Overline' in p) return nest(p.Overline, line, renderNested, offset, (nodes) => <span class={'overline'}>{nodes}</span>)
  if ('Spoiler' in p) return nest(p.Spoiler, line, renderNested, offset, (nodes) => <span class={'post-spoiler'}>{nodes}</span>)
  if ('Strike' in p) return nest(p.Strike, line, renderNested, offset, (nodes) => <s>{nodes}</s>)
  if ('Sup' in p) return nest(p.Sup, line, renderNested, offset, (nodes) => <sup>{nodes}</sup>)
  if ('Sub' in p) return nest(p.Sub, line, renderNested, offset, (nodes) => <sub>{nodes}</sub>)
  if ('Fold' in p) {
    const first = p.Fold.children[0]
    const leading = first && 'Plain' in first ? first.Plain.match(/^\n+/)?.[0].length ?? 0 : 0
    const start = advance(offset, p.Fold.title.length + 1 + leading)
    const end = offset === undefined ? undefined : offset + postPartText(p, true, opts.refContext).length
    const reveal = () => {
      if (start === undefined || end === undefined) return false
      const active = opts.activeMatch()
      return !!active && active.end > start && active.start < end
    }
    return {
      nodes: [
        <Fold title={p.Fold.title} titleContent={render(p.Fold.title, offset)} reveal={reveal()}>
          {renderNested(trimFoldEdges(p.Fold.children), { quote: false, start: true }, start).nodes}
        </Fold>,
      ],
      line: { quote: false, start: true },
    }
  }
  if ('ReplyTo' in p) {
    const num = p.ReplyTo.post
    const targetForumId = toHex(p.ReplyTo.forum)
    const quotedId = () => opts.postId(p.ReplyTo.board, num, targetForumId)
    const mine = () => !!opts.refContext.replySuffix?.(p.ReplyTo)
    const label = () => render(postPartText(p, true, opts.refContext), offset)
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
        parts={opts.refContext.secretParts?.(p.Secret) ?? null}
        placeholder={render(opts.refContext.secretPlaceholder ?? '', offset)}
        renderNested={(parts) => renderNested(parts, { quote: line.quote, start: line.start }, offset).nodes}
      />
    )
    return { nodes: [element], line: { quote: line.quote, start: false } }
  }
  return { nodes: [], line }
}

function renderLink(p: Extract<PostPartInput, { Link: unknown }>, renderNested: RenderNested, offset?: number): JSX.Element {
  return (
    <PostLink class={'link-card inline-flex h-linkcard w-linkcard cursor-pointer items-center justify-center overflow-hidden break-words rounded-adj-sm bg-panel2 p-1.5 text-center font-semibold text-accent hover:bg-hover'} href={p.Link.url} {...(isExternal(p.Link.url) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {renderNested(p.Link.children, { quote: false, start: true }, offset).nodes}
    </PostLink>
  )
}

function renderParts(parts: PostPartInput[], opts: RenderOpts, renderNested: RenderNested, line: LineState, offset?: number): RenderResult {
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
      const links: JSX.Element[] = []
      for (let k = i; k < j; k++) {
        const part = parts[k]
        if ('Link' in part) links.push(renderLink(part, renderNested, offset))
        if (offset !== undefined) offset += postPartText(part, true, opts.refContext).length
      }
      out.push(<span class={'inline-flex flex-wrap gap-1.5'}>{links}</span>)
      state = { quote: state.quote, start: false }
      if (breakAfter) {
        out.push('\n')
        state = { quote: false, start: true }
      }
      i = j
    } else {
      const rendered = renderPart(p, opts, renderNested, state, offset)
      out.push(rendered.nodes)
      state = rendered.line
      if (offset !== undefined) offset += postPartText(p, true, opts.refContext).length
      i++
    }
  }
  return { nodes: out, line: state }
}

export function renderHighlightedText(
  text: string,
  offset: number,
  matches: readonly ThreadSearchMatch[],
  activeMatch: () => ThreadSearchMatch | undefined,
): JSX.Element {
  const end = offset + text.length
  let first = 0
  let last = matches.length
  while (first < last) {
    const middle = Math.floor((first + last) / 2)
    if (matches[middle].end <= offset) first = middle + 1
    else last = middle
  }
  if (!text || first === matches.length || matches[first].start >= end) return text

  const nodes: JSX.Element[] = []
  let cursor = 0
  for (let index = first; index < matches.length && matches[index].start < end; index++) {
    const match = matches[index]
    const start = Math.max(0, match.start - offset)
    const next = Math.min(text.length, match.end - offset)
    if (cursor < start) nodes.push(text.slice(cursor, start))
    nodes.push(
      <mark class="thread-search-mark" data-search-start={match.start} data-search-active={activeMatch() === match ? '' : undefined}>
        {text.slice(start, next)}
      </mark>,
    )
    cursor = next
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))
  return nodes
}

export function PostContent(props: {
  parts: PostPartInput[]
  author: string | null
  threadId: string
  relayUrl: string
  forumId: string
  slug: string
  threadNum?: number
  refContext: RefContext
  offset: number
  searchMatches?: readonly ThreadSearchMatch[]
  activeMatch?: ThreadSearchMatch
}) {
  const nav = useNav()
  const { threadPath } = useRoutes()
  const controller = useForumController()
  const read = useForumQueries()
  const inputs = createMemo(
    () => ({
      parts: props.parts,
      author: props.author,
      threadId: props.threadId,
      relayUrl: props.relayUrl,
      forumId: props.forumId,
      slug: props.slug,
      threadNum: props.threadNum,
    }),
    undefined,
    {
      equals: (a, b) =>
        a.parts === b.parts &&
        a.threadId === b.threadId &&
        a.author === b.author &&
        a.relayUrl === b.relayUrl &&
        a.forumId === b.forumId &&
        a.slug === b.slug &&
        a.threadNum === b.threadNum,
    },
  )
  const content = createMemo(() => {
    const current = inputs()
    const matches = props.searchMatches
    const activeMatch = () => props.activeMatch
    const opts: RenderOpts = {
      resolvePost: controller.resolvePost,
      postId: read.postId,
      threadPath,
      author: current.author,
      resolveRelayUrl: read.relayUrl,
      refContext: props.refContext,
      renderText: (text, offset) => matches && offset !== undefined ? renderHighlightedText(text, offset, matches, activeMatch) : text,
      activeMatch,
      hasPost: (id) => read.containsPost(current.forumId, current.threadId, id),
      relayUrl: current.relayUrl,
      navigate: nav.navigate,
      forumIdHex: current.forumId,
      slug: current.slug,
      threadNum: current.threadNum,
    }
    const renderNested: RenderNested = (parts, line, offset) => renderParts(parts, opts, renderNested, line, offset)
    return renderNested(current.parts, { quote: false, start: true }, matches?.length ? props.offset : undefined).nodes
  })
  return <>{content()}</>
}
