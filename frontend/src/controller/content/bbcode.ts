import { encryptSecret, type SecretKey } from '../io/crypto/secret'
import type { PostPartInput } from '../io/ech/protocol/types'
import { serializePostParts } from '../io/ech/protocol/types'

import { publicPostPart, scanBbCode, type ParsedPart, type PostRef, type ResolvedReply } from '../../model/content/bbcode'

export type { ParsedPart, PostRef, ResolvedReply }
export type PostResolver = (ref: PostRef) => Promise<ResolvedReply | null>

export async function parseBbCode(text: string, resolvePost?: PostResolver): Promise<ParsedPart[]> {
  const scanner = scanBbCode(text, resolvePost ? 'lookup' : undefined)
  let result = scanner.next()
  while (!result.done) result = scanner.next(await resolvePost!(result.value))
  return result.value
}

export async function finalizeParts(
  parts: ParsedPart[],
  secret: SecretKey | null,
  secretRefs?: Map<number, PostPartInput>,
): Promise<PostPartInput[]> {
  const seen = new Set<string>()
  const replyKeys: Uint8Array[] = []
  collectReplyKeys(parts, seen, replyKeys)

  return convertParts(parts, secret, replyKeys, secretRefs)
}

function collectReplyKeys(parts: ParsedPart[], seen: Set<string>, replyKeys: Uint8Array[]) {
  for (const p of parts) {
    if (p.kind === 'reply') {
      if (p.author && p.author.length === 96) {
        const point = p.author.slice(32, 64)
        const hex = Array.from(point, b => b.toString(16).padStart(2, '0')).join('')
        if (!seen.has(hex)) {
          seen.add(hex)
          replyKeys.push(point)
        }
      }
    } else if (p.kind === 'formatted' || p.kind === 'link' || p.kind === 'fold') {
      collectReplyKeys(p.children, seen, replyKeys)
    } else if (p.kind === 'secret') {
      collectReplyKeys(p.children, seen, replyKeys)
    }
  }
}

async function convertParts(
  parts: ParsedPart[],
  secret: SecretKey | null,
  replyKeys: Uint8Array[],
  secretRefs?: Map<number, PostPartInput>,
): Promise<PostPartInput[]> {
  const out: PostPartInput[] = []
  for (const p of parts) {
    if (p.kind === 'secretRef') {
      const original = secretRefs?.get(p.index)
      if (original) out.push(original)
    } else if (p.kind === 'secret') {
      if (!secret) continue
      const children = await convertParts(p.children, secret, replyKeys, secretRefs)
      out.push(await encryptSecret(serializePostParts(children), secret, replyKeys))
    } else {
      const children = 'children' in p ? await convertParts(p.children, secret, replyKeys, secretRefs) : undefined
      const part = publicPostPart(p, children)
      if (part) out.push(part)
    }
  }
  return out
}

export function firstPlainLine(parts: PostPartInput[]): string {
  for (const p of parts) {
    const s = firstPlainLineOfPart(p)
    if (s && s.trim()) return s
  }
  return ''
}

function firstPlainLineOfPart(p: PostPartInput): string | null {
  if ('Plain' in p) return p.Plain
  if ('Bold' in p) return firstPlainLine(p.Bold)
  if ('Italic' in p) return firstPlainLine(p.Italic)
  if ('Underline' in p) return firstPlainLine(p.Underline)
  if ('Overline' in p) return firstPlainLine(p.Overline)
  if ('Spoiler' in p) return firstPlainLine(p.Spoiler)
  if ('Strike' in p) return firstPlainLine(p.Strike)
  if ('Sup' in p) return firstPlainLine(p.Sup)
  if ('Sub' in p) return firstPlainLine(p.Sub)
  if ('Fold' in p) return p.Fold.title || firstPlainLine(p.Fold.children)
  return null
}
