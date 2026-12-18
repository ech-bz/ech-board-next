import { validBoardSlug } from '../rules/board'
import { fromHex } from './hex'
import type { PostPart } from './postPart'

type VariantName = 'Bold' | 'Italic' | 'Underline' | 'Overline' | 'Spoiler' | 'Strike' | 'Sup' | 'Sub'

const TAG_MAP: Record<string, VariantName> = {
  b: 'Bold',
  i: 'Italic',
  u: 'Underline',
  o: 'Overline',
  spoiler: 'Spoiler',
  s: 'Strike',
  sup: 'Sup',
  sub: 'Sub',
}

export type PostRef = { forum?: string; board?: string; postNum: number }
export type ResolvedReply = { forum: Uint8Array; board: string; post: number; author?: Uint8Array }
type ReplyMode = 'lookup' | 'qualified'

function parsePostRef(raw: string): PostRef | null {
  const parts = raw.split('/')
  if (parts.length > 1 && parts[0] === '') parts.shift()
  let forum: string | undefined
  let board: string | undefined
  let numStr: string
  if (parts.length === 1) {
    numStr = parts[0]
  } else if (parts.length === 2) {
    board = parts[0]
    numStr = parts[1]
  } else if (parts.length === 3) {
    forum = parts[0]
    board = parts[1]
    numStr = parts[2]
  } else {
    return null
  }
  if (!/^\d+$/.test(numStr)) return null
  return { forum: forum || undefined, board: board || undefined, postNum: parseInt(numStr, 10) }
}

function qualifiedReply(ref: PostRef): ResolvedReply | null {
  const { forum, board, postNum } = ref
  if (!forum || !/^[0-9a-f]{64}$/i.test(forum) || !board || !validBoardSlug(board)) return null
  if (!Number.isSafeInteger(postNum) || postNum < 1) return null
  return { forum: fromHex(forum), board, post: postNum }
}

export type ParsedPart =
  | { kind: 'plain'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'formatted'; variant: VariantName; children: ParsedPart[] }
  | { kind: 'secret'; children: ParsedPart[] }
  | { kind: 'secretRef'; index: number }
  | { kind: 'link'; url: string; children: ParsedPart[] }
  | { kind: 'fold'; title: string; children: ParsedPart[] }
  | { kind: 'reply'; forum: Uint8Array; board: string; post: number; author?: Uint8Array }

export function* scanBbCode(text: string, replyMode?: ReplyMode): Generator<PostRef, ParsedPart[], ResolvedReply | null> {
  const result: ParsedPart[] = []
  let i = 0

  while (i < text.length) {
    if (text[i] === '>' && text[i + 1] === '>' && replyMode) {
      const start = i + 2
      let end = start
      while (end < text.length && /[A-Za-z0-9/:._-]/.test(text[end])) end++
      let raw = text.slice(start, end)
      while (raw.length > 0 && !/[A-Za-z0-9]/.test(raw[raw.length - 1])) raw = raw.slice(0, -1)
      const ref = parsePostRef(raw)
      let resolved: ResolvedReply | null = null
      if (ref) resolved = replyMode === 'lookup' ? yield ref : qualifiedReply(ref)
      if (resolved) {
        result.push({ kind: 'reply', forum: resolved.forum, board: resolved.board, post: resolved.post, author: resolved.author })
        i = start + raw.length
        continue
      }
      pushPlain(result, '>>')
      i += 2
      continue
    }

    if (text[i] !== '[') {
      let end = text.indexOf('[', i)
      if (end === -1) end = text.length
      const gtGt = replyMode ? text.indexOf('>>', i) : -1
      if (gtGt !== -1 && gtGt < end) end = gtGt
      if (end > i) {
        pushPlain(result, text.slice(i, end))
      }
      i = end
      continue
    }

    const closeBracket = text.indexOf(']', i)
    if (closeBracket === -1) {
      pushPlain(result, text.slice(i))
      break
    }

    const tag = text.slice(i + 1, closeBracket)
    const closing = tag.startsWith('/')
    const tagName = closing ? tag.slice(1) : tag

    if (closing) {
      pushPlain(result, text[i])
      i++
      continue
    }

    const secretRef = /^secret_(\d+)$/.exec(tagName)
    if (secretRef) {
      result.push({ kind: 'secretRef', index: parseInt(secretRef[1], 10) })
      i = closeBracket + 1
      continue
    }

    if (tagName === 'secret') {
      const closeTag = '[/secret]'
      const endTag = text.indexOf(closeTag, closeBracket + 1)
      if (endTag === -1) {
        pushPlain(result, text.slice(i, closeBracket + 1))
        i = closeBracket + 1
        continue
      }
      const inner = text.slice(closeBracket + 1, endTag)
      const children = yield* scanBbCode(inner, replyMode)
      result.push({ kind: 'secret', children })
      i = endTag + closeTag.length
      continue
    }

    if (tagName.startsWith('url=')) {
      const url = tag.slice(4)
      const closeTag = '[/url]'
      const endTag = text.indexOf(closeTag, closeBracket + 1)
      if (endTag === -1) {
        pushPlain(result, text.slice(i, closeBracket + 1))
        i = closeBracket + 1
        continue
      }
      const inner = text.slice(closeBracket + 1, endTag)
      const children = yield* scanBbCode(inner, replyMode === 'qualified' ? undefined : replyMode)
      result.push({ kind: 'link', url, children })
      i = endTag + closeTag.length
      continue
    }

    if (tagName.startsWith('fold=')) {
      const title = tag.slice(5)
      const endTag = findMatchingFoldClose(text, closeBracket + 1)
      if (endTag === -1) {
        pushPlain(result, text.slice(i, closeBracket + 1))
        i = closeBracket + 1
        continue
      }
      const inner = text.slice(closeBracket + 1, endTag)
      const children = yield* scanBbCode(inner, replyMode)
      result.push({ kind: 'fold', title, children })
      i = endTag + FOLD_CLOSE.length
      continue
    }

    if (tagName === 'code') {
      const codeClose = '[/code]'
      const endTag = text.indexOf(codeClose, closeBracket + 1)
      if (endTag === -1) {
        pushPlain(result, text.slice(i, closeBracket + 1))
        i = closeBracket + 1
        continue
      }
      const inner = text.slice(closeBracket + 1, endTag)
      result.push({ kind: 'code', text: inner })
      i = endTag + codeClose.length
      continue
    }

    const variant = TAG_MAP[tagName]
    if (!variant) {
      pushPlain(result, text[i])
      i++
      continue
    }

    const closeTag = `[/${tagName}]`
    const endTag = findMatchingClose(text, tagName, closeBracket + 1)
    if (endTag === -1) {
      pushPlain(result, text.slice(i, closeBracket + 1))
      i = closeBracket + 1
      continue
    }

    const inner = text.slice(closeBracket + 1, endTag)
    const children = yield* scanBbCode(inner, replyMode)
    result.push({ kind: 'formatted', variant, children })
    i = endTag + closeTag.length
  }

  return result
}

function pushPlain(result: ParsedPart[], text: string) {
  const last = result[result.length - 1]
  if (last && last.kind === 'plain') {
    last.text += text
  } else {
    result.push({ kind: 'plain', text })
  }
}

const FOLD_OPEN = '[fold='
const FOLD_CLOSE = '[/fold]'

function findMatchingFoldClose(text: string, from: number): number {
  let depth = 1
  let pos = from
  while (pos < text.length) {
    const nextOpen = text.indexOf(FOLD_OPEN, pos)
    const nextClose = text.indexOf(FOLD_CLOSE, pos)
    if (nextClose === -1) return -1
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++
      pos = nextOpen + FOLD_OPEN.length
      continue
    }
    depth--
    if (depth === 0) return nextClose
    pos = nextClose + FOLD_CLOSE.length
  }
  return -1
}

function findMatchingClose(text: string, tagName: string, from: number): number {
  const open = `[${tagName}]`
  const close = `[/${tagName}]`
  let depth = 1
  let pos = from
  while (pos < text.length) {
    const nextOpen = text.indexOf(open, pos)
    const nextClose = text.indexOf(close, pos)
    if (nextClose === -1) return -1
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++
      pos = nextOpen + open.length
      continue
    }
    depth--
    if (depth === 0) return nextClose
    pos = nextClose + close.length
  }
  return -1
}

export function publicPostPart(part: ParsedPart, children: PostPart[] = []): PostPart | undefined {
  switch (part.kind) {
    case 'plain': return { Plain: part.text }
    case 'code': return { Code: part.text }
    case 'reply': return { ReplyTo: { forum: part.forum, board: part.board, post: part.post } }
    case 'link': return { Link: { url: part.url, children } }
    case 'fold': return { Fold: { title: part.title, children } }
    case 'formatted': return { [part.variant]: children } as PostPart
    default: return
  }
}

export function parsePublicBbCode(text: string): PostPart[] {
  const convert = (parts: ParsedPart[]): PostPart[] => parts.flatMap((part) => {
    if (part.kind === 'secret' || part.kind === 'secretRef') return []
    const result = publicPostPart(part, 'children' in part ? convert(part.children) : undefined)
    return result ? [result] : []
  })
  const parsed = scanBbCode(text, 'qualified').next()
  return parsed.done ? convert(parsed.value) : []
}
