import { blake2b } from '@noble/hashes/blake2'
import { describeError } from '../../model/errors'
import { requestedGeneration, requestsPostcount } from '../../model/content/requests'
import type { Poll } from '../../model/entities/post'
import type { RoleOption } from '../../model/rules/roles'
import type { ComposerDraft } from '../../model/state/composer'
import type { ForumState } from '../../model/state/forum'
import { finalizeParts, parseBbCode } from '../content/bbcode'
import { makePostResolver } from '../content/postResolver'
import type { ForumGateway } from '../forumGateway'
import { forumChanges } from '../ingestion/pages'
import { stripExif } from '../io/browser/exif'
import { Calls, type Call, type ForumApi } from '../io/ech/forumApi'
import { EntityId } from '../io/ech/protocol/entityId'
import { PostKeySchema, ThreadKeySchema, type UserRequests } from '../io/ech/protocol/entities'
import { randomTweak } from '../io/crypto/identity'
import { serializePostParts } from '../io/ech/protocol/types'
import * as relayApi from '../io/ech/relay'
import type { EntityUpdate } from '../state/entities.types'

const text = new TextEncoder()
const HASH_CHUNK = 4 * 1024 * 1024

function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (scheduler?.yield) return scheduler.yield()
  return new Promise((resolve) => window.setTimeout(resolve, 0))
}

async function hashBytes(bytes: Uint8Array): Promise<string> {
  const hash = blake2b.create({ dkLen: 32 })
  for (let offset = 0; offset < bytes.length; offset += HASH_CHUNK) {
    hash.update(bytes.subarray(offset, offset + HASH_CHUNK))
    await yieldToMain()
  }
  return relayApi.hex(hash.digest())
}

function postTweak(role?: RoleOption): Uint8Array {
  return role?.tweak ?? randomTweak()
}

export interface PostSubmitCtx {
  gateway: ForumGateway
  model: ForumState
  receive: (changes: EntityUpdate) => void
  forumId: string
  relayUrl: string
  boardId: string
  slug: string
  threadId?: string
  role?: RoleOption
}

export interface PostFormState {
  text: string
  name: string
  withFlag: boolean
  files: File[]
  stripExif: boolean
  selfAdmin?: boolean
  poll: ComposerDraft['poll']
}

export function composerForm(draft: ComposerDraft): PostFormState {
  return {
    text: draft.text, name: draft.name, withFlag: draft.withFlag, files: draft.files.slice(),
    stripExif: draft.stripExifOn, selfAdmin: draft.selfAdmin,
    poll: draft.poll ? { ...draft.poll, choices: draft.poll.choices.slice() } : null,
  }
}

export type Progress = (loaded: number, total: number) => void

async function uploadAll(files: File[], stripExifOn: boolean): Promise<{ hashes: string[]; blobs: Uint8Array[] }> {
  const hashes: string[] = []
  const blobs: Uint8Array[] = []
  for (const file of files) {
    const raw = new Uint8Array(await file.arrayBuffer())
    const bytes = stripExifOn && file.type.startsWith('image/') ? await stripExif(raw) : raw
    hashes.push(await hashBytes(bytes))
    blobs.push(bytes)
  }
  return { hashes, blobs }
}

function textBlob(value: string): { hash: string; blob: Uint8Array } | null {
  if (!value.trim()) return null
  const bytes = text.encode(value)
  return { hash: relayApi.hex(blake2b(bytes, { dkLen: 32 })), blob: bytes }
}

function splitName(value: string): { name: string; trip: string | null } {
  const index = value.indexOf('#')
  if (index < 0) return { name: value, trip: null }
  return { name: value.slice(0, index), trip: value.slice(index) }
}

function powBits(ctx: PostSubmitCtx): number {
  const scope = ctx.model.scopes[ctx.forumId]
  const board = scope?.entities.boards[ctx.boardId]?.powBits ?? 0
  const forum = scope?.entities.forums[EntityId.forum()]?.powBits ?? 0
  return Math.max(board, forum)
}

async function append(
  ctx: PostSubmitCtx,
  api: ForumApi,
  entry: {
    call: Call
    blobs: { hash: string; bytes: Uint8Array }[]
    tweak: Uint8Array
    requests: UserRequests
    trip: string | null
  },
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<{ txid: string; result: Uint8Array }> {
  let bits = 0
  let refreshed = false
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    try {
      return await api.append(entry.call, attempt === 0 ? entry.blobs : [], entry.tweak, undefined, entry.requests, entry.trip, bits, onProgress, signal)
    } catch (error) {
      const failure = describeError(error)
      if (typeof failure === 'string' || failure.code !== 'PowRequired' || attempt >= 5) throw error
      const required = failure.params.bits
      if (typeof required === 'number') {
        if (required <= bits) throw error
        bits = required
      } else {
        const cached = powBits(ctx)
        if (attempt === 0 && cached > 0) {
          bits = cached
        } else {
          if (refreshed) throw error
          refreshed = true
          signal?.throwIfAborted()
          ctx.receive(forumChanges(await ctx.gateway.readForum(ctx.relayUrl)))
          const current = powBits(ctx)
          if (current === bits) throw error
          bits = current
        }
      }
    }
  }
}

async function prepare(
  ctx: PostSubmitCtx,
  form: PostFormState,
  tweak: Uint8Array,
): Promise<{ textHash: string | null; media: string[]; nameHash: string | null; trip: string | null; postcount: boolean; generation: UserRequests['generation']; blobs: Uint8Array[]; poll: Poll | null }> {
  const api = await ctx.gateway.connect(ctx.relayUrl)
  const parsed = await parseBbCode(
    form.text,
    makePostResolver({
      gateway: ctx.gateway,
      model: ctx.model,
      forumId: ctx.forumId,
      boardId: ctx.boardId,
      slug: ctx.slug,
      relayUrl: ctx.relayUrl,
      receive: ctx.receive,
    }),
  )
  const secret = api.identity.secret(api.root, tweak)
  const parts = await finalizeParts(parsed, secret)
  const generation = requestedGeneration(parts)
  const blobs: Uint8Array[] = []
  let hash: string | null = null
  if (parts.length > 0) {
    const blob = serialize(parts)
    blobs.push(blob)
    hash = relayApi.hex(blake2b(blob, { dkLen: 32 }))
  }
  const media = await uploadAll(form.files, form.stripExif)
  blobs.push(...media.blobs)
  const name = splitName(form.name)
  const blob = textBlob(name.name)
  if (blob) blobs.push(blob.blob)
  let poll: Poll | null = null
  if (form.poll) {
    const title = text.encode(form.poll.title.trim())
    if (title.length) blobs.push(title)
    poll = {
      titleHash: blake2b(title, { dkLen: 32 }),
      multiple: form.poll.multiple,
      minPosts: Number(form.poll.minPosts),
      choices: form.poll.choices.map((choice) => {
        const bytes = text.encode(choice.trim())
        blobs.push(bytes)
        return { hash: blake2b(bytes, { dkLen: 32 }), count: 0n }
      }),
    }
  }
  return { textHash: hash, media: media.hashes, nameHash: blob ? blob.hash : null, trip: name.trip, postcount: requestsPostcount(parts), generation, blobs, poll }
}

function serialize(parts: unknown): Uint8Array {
  return serializePostParts(parts as never)
}

export async function submitNewThread(
  ctx: PostSubmitCtx,
  form: PostFormState,
  subject: string,
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<{ thread: number } | null> {
  const tweak = postTweak(ctx.role)
  const { textHash: hash, media, nameHash, trip, postcount, generation, blobs, poll } = await prepare(ctx, form, tweak)
  const api = await ctx.gateway.connect(ctx.relayUrl)
  const topic = textBlob(subject)
  if (topic) blobs.push(topic.blob)
  const result = await append(ctx, api, {
    call: Calls.thread.create_v2(ctx.boardId, topic ? topic.hash : null, hash, media, nameHash, poll, !!form.selfAdmin),
    blobs: blobs.map((bytes) => ({ hash: '', bytes })),
    tweak,
    requests: { geo: form.withFlag, trip: trip !== null, postcount, generation },
    trip,
  }, onProgress, signal)
  return { thread: Number(ThreadKeySchema.parse(result.result).number) }
}

export async function submitReply(
  ctx: PostSubmitCtx & { threadId: string; threadNumber: number },
  form: PostFormState,
  onProgress: Progress,
  signal?: AbortSignal,
): Promise<{ post: number } | null> {
  const tweak = postTweak(ctx.role)
  const { textHash: hash, media, nameHash, trip, postcount, generation, blobs, poll } = await prepare(ctx, form, tweak)
  const api = await ctx.gateway.connect(ctx.relayUrl)
  const result = await append(ctx, api, {
    call: Calls.post.create_v2(ctx.boardId, EntityId.thread(ctx.slug, ctx.threadNumber), hash, media, nameHash, poll),
    blobs: blobs.map((bytes) => ({ hash: '', bytes })),
    tweak,
    requests: { geo: form.withFlag, trip: trip !== null, postcount, generation },
    trip,
  }, onProgress, signal)
  return { post: Number(PostKeySchema.parse(result.result).number) }
}
