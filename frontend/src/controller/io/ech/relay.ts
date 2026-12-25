import { responseError } from './errors'
import { contentUrl, type ContentPath } from '../../../model/content/content'
import { RequestError } from '../../../model/errors'
import type { RelayEndpoint } from '../../../model/content/url'
import { IcannRelayEndpoint } from './icann'
import { isUnsHost, UnsRelayEndpoint } from './uns'
import type { BcsType } from '@mysten/bcs'
import { bcs, toHex as hex, fromHex as unhex } from '@mysten/bcs'
import { blake2b } from '@noble/hashes/blake2'
export { toHex as hex, fromHex as unhex } from '@mysten/bcs'

import { SERVER_URL } from '../browser/relays'
import { Identity } from '../crypto/identity'
import { fetchRelay, retryFetch, uploadRelay } from './transport'
import type { BoardCursor } from '../../../model/entities/board'
import {
  BoardCursorSchema,
  BoardEntitySchema,
  BoardPageSchema,
  ForumEntitySchema,
  ForumPageSchema,
  NewcomerPowEntitySchema,
  PostPageSchema,
  ThreadMetaSchema,
  ThreadPageSchema,
  TransactionWithResultSchema,
  UserEntitySchema,
  encodeUserRequests,
  type BoardEntity,
  type BoardPageEntity,
  type ForumEntity,
  type ForumPageEntity,
  type PostPageEntity,
  type ThreadPageEntity,
  type TransactionWithResult,
  type UserEntity,
  type UserRequests,
} from './protocol/entities'
import { EntityId } from './protocol/entityId'
import {
  ResourcesSchema,
  MediaMetaSchema,
  type Media,
  SignedSchema,
  UserPartSchema,
  type Call,
  type Esid,
  type Resources,
  type UserPart,
} from './protocol/transactions'

const CONTENT_TYPE = 'application/octet-stream'
const CONNECT_ATTEMPTS = 3
const EXTENDED_RESPONSE_TIMEOUT = 30_000
const AGI_RESPONSE_TIMEOUT = 150_000
const NEWCOMER_POST_LIMIT = 25n
const NEWCOMER_WINDOW_MS = 30_000
const QUIET_WINDOWS_PER_STEP = 6n
const BASELINE_SCALE = 8
export const NO_REQUESTS: UserRequests = { geo: false, trip: false, postcount: false, generation: null }
const BASE = SERVER_URL

export type Relay = {
  base: string
  endpoint: RelayEndpoint
  root: Uint8Array
  program: Uint8Array
}

export type Access = {
  tweak?: Uint8Array
  decrypt?: Esid[]
}

export function connectionInfo(base: string, value: unknown, endpoint: RelayEndpoint): Relay {
  if (!value || typeof value !== 'object' || !('root' in value) || !('program' in value)
    || typeof value.root !== 'string' || typeof value.program !== 'string') {
    throw new Error('Server did not provide root and program. Update ech-board-server.')
  }
  const root = unhex(value.root)
  const program = unhex(value.program)
  if (root.length !== 32 || program.length !== 32) throw new Error('Invalid relay connection info')
  return { base: base.replace(/\/$/, ''), endpoint, root, program }
}

function relayEndpoint(base: string): Promise<RelayEndpoint> {
  let host: string | null = null
  try {
    host = new URL(base).host
  } catch { }
  return host !== null && isUnsHost(host)
    ? UnsRelayEndpoint.create(base)
    : IcannRelayEndpoint.create(base)
}

export async function connect(base = BASE): Promise<Relay> {
  base = base.replace(/\/$/, '')
  const endpoint = await relayEndpoint(base)
  const response = await retryFetch(endpoint, () => `${endpoint.endpointOf()}/api/root`, {}, { maxAttempts: CONNECT_ATTEMPTS })
  if (!response.ok) throw responseError(response)
  return connectionInfo(base, JSON.parse(new TextDecoder().decode(response.bytes)), endpoint)
}

export function txid(relay: Relay, user: UserPart): string {
  return hex(
    blake2b(
      bcs.tuple([bcs.bytes(32), UserPartSchema]).serialize([relay.root, user]).toBytes(),
      { dkLen: 32 },
    ),
  )
}

export function call(relay: Relay, functionName: string, args: Uint8Array): Call {
  return {
    program: { $kind: 'Txid' as const, Txid: relay.program },
    function: functionName,
    args,
  }
}

export type Submission = {
  request: Call
  access: Access
  requests: UserRequests
  trip: string | null
  powBits?: number
  blobs?: Uint8Array[]
  hasAttachments?: boolean
}

export async function submit(
  relay: Relay,
  identity: Identity,
  entries: Submission[],
  onPrepared?: (txid: string) => void,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ txid: string; result: Uint8Array }[]> {
  const form = new FormData()
  const txids: string[] = []
  for (const entry of entries) {
    signal?.throwIfAborted()
    const ctx = encodeUserRequests(entry.requests)
    const user = entry.powBits
      ? await identity.grind(relay.root, ctx, entry.request, entry.powBits, entry.access.tweak, signal)
      : identity.sign(relay.root, ctx, entry.request, entry.access.tweak)
    signal?.throwIfAborted()
    txids.push(txid(relay, user))
    const payload = SignedSchema.serialize({ user, decryptions: entry.access.decrypt ?? [] }).toBytes()
    form.append('signed', new Blob([payload.slice().buffer as ArrayBuffer], { type: CONTENT_TYPE }))
  }
  const batch = bcs.vector(bcs.bytes(32)).serialize(txids.map(unhex)).toBytes()
  const binding = hex(blake2b(batch, { dkLen: 32 }))
  if (entries.some((entry) => entry.trip !== null)) {
    for (const entry of entries) form.append('trip', entry.trip ?? '')
  }
  for (const entry of entries) {
    for (const blob of entry.blobs ?? []) {
      form.append('blob', new Blob([blob.slice().buffer as ArrayBuffer], { type: CONTENT_TYPE }))
    }
  }
  for (const txid of txids) onPrepared?.(txid)
  let responseTimeout: number | undefined
  if (entries.some(({ requests }) => requests.generation === 'Agi')) {
    responseTimeout = AGI_RESPONSE_TIMEOUT
  } else if (entries.some(({ requests, hasAttachments }) => hasAttachments || requests.generation !== null)) {
    responseTimeout = EXTENDED_RESPONSE_TIMEOUT
  }
  const response = await uploadRelay(relay.endpoint, '/api/submit', form, signal, onProgress, responseTimeout, { binding })
  if (!response.ok) throw responseError(response)
  const results = bcs.vector(bcs.byteVector()).parse(response.bytes)
  return txids.map((txid, index) => ({ txid, result: results[index] }))
}

async function post(relay: Relay, endpoint: string, payload: Uint8Array, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetchRelay(relay.endpoint, `/api/${endpoint}`, {
    method: 'POST',
    body: payload.slice().buffer,
    signal,
  })
  if (!response.ok) throw responseError(response)
  return response.bytes
}

async function read<T>(
  relay: Relay,
  identity: Identity,
  request: Call,
  access: Access,
  schema: BcsType<any, any, any>,
): Promise<Resources<T>> {
  const [bytes] = await query(relay, identity, [{ request, access }])
  return parseResources<T>(bytes, schema)
}

async function readRaw<T>(
  relay: Relay,
  identity: Identity,
  request: Call,
  access: Access,
  schema: BcsType<any, any, any>,
): Promise<T> {
  const [bytes] = await query(relay, identity, [{ request, access }])
  return schema.parse(bytes)
}

export function parseResources<T>(bytes: Uint8Array, schema: BcsType<any, any, any>): Resources<T> {
  const parsed = ResourcesSchema(schema).parse(bytes)
  return {
    view: parsed.view as T,
    contents: new Map(
      Array.from(parsed.contents, ([hash, bytes]) => [hex(hash), bytes]),
    ),
    attachments: new Map(
      Array.from(parsed.attachments, ([hash, media]) => [hex(hash), media]),
    ),
    transactions: new Map(
      Array.from(parsed.transactions, ([hash, tx]) => [hex(hash), tx]),
    ),
  }
}

export type Query = {
  request: Call
  access: Access
}

export async function query(
  relay: Relay,
  identity: Identity,
  queries: Query[],
  signal?: AbortSignal,
): Promise<Uint8Array[]> {  const body = queries.map(({ request, access }) => ({
    user: identity.sign(relay.root, encodeUserRequests(NO_REQUESTS), request, access.tweak),
    decryptions: access.decrypt ?? [],
  }))
  const payload = bcs.vector(SignedSchema).serialize(body).toBytes()
  const bytes = await post(relay, 'query', payload, signal)
  return bcs.vector(bcs.byteVector()).parse(bytes)
}

export async function readTransactions(relay: Relay, txids: Uint8Array[], signal?: AbortSignal): Promise<Map<string, TransactionWithResult>> {
  const payload = bcs.vector(bcs.bytes(32)).serialize(txids).toBytes()
  const bytes = await post(relay, 'transactions', payload, signal)
  const parsed = bcs.map(bcs.bytes(32), TransactionWithResultSchema).parse(bytes)
  return new Map(Array.from(parsed, ([hash, transaction]) => [hex(hash), transaction]))
}

export async function readMetadata(
  relay: Relay,
  identity: Identity,
  access: Access,
  board?: string,
  thread?: number,
) {
  const requests = [
    call(relay, 'forum.meta', unhex(EntityId.forum())),
    call(relay, 'forum.page', unhex(EntityId.forum())),
  ]
  if (board !== undefined) requests.push(call(relay, 'board.meta', unhex(EntityId.board(board))))
  if (board !== undefined && thread !== undefined) requests.push(call(relay, 'thread.meta', unhex(EntityId.thread(board, thread))))
  const results = await query(
    relay,
    identity,
    requests.map((request) => ({ request, access })),
  )
  return {
    forum: parseResources<typeof ForumEntitySchema.$inferType>(results[0], ForumEntitySchema),
    boards: parseResources<ForumPageEntity>(results[1], ForumPageSchema),
    board: results[2] ? parseResources<typeof BoardEntitySchema.$inferType>(results[2], BoardEntitySchema) : null,
    thread: results[3] ? parseResources<typeof ThreadMetaSchema.$inferType>(results[3], ThreadMetaSchema) : null,
  }
}

export function readBoard(
  relay: Relay,
  identity: Identity,
  id: string,
  before: BoardCursor | null,
  access: Access,
): Promise<Resources<BoardPageEntity>> {
  const args = boardPageArgs(id, before)
  return read<BoardPageEntity>(
    relay,
    identity,
    call(relay, 'board.page', args),
    access,
    BoardPageSchema,
  )
}

export async function readThreadPages(
  relay: Relay,
  identity: Identity,
  id: string,
  cursors: number[],
  access: Access,
): Promise<Resources<ThreadPageEntity>[]> {
  if (cursors.length === 0) return []
  const requests = cursors.map((after) => call(relay, 'thread.page', threadPageArgs(id, after)))
  const results = await query(
    relay,
    identity,
    requests.map((request) => ({ request, access })),
  )
  return results.map((bytes) => parseResources<ThreadPageEntity>(bytes, ThreadPageSchema))
}

export function readPost(
  relay: Relay,
  identity: Identity,
  id: Uint8Array,
  access: Access,
): Promise<Resources<PostPageEntity>> {
  return read<PostPageEntity>(
    relay,
    identity,
    call(relay, 'post.get', id),
    access,
    PostPageSchema,
  )
}

export async function readThreadMetadata(relay: Relay, identity: Identity, ids: string[], access: Access, signal?: AbortSignal) {
  const results = await query(relay, identity, ids.map((id) => ({ request: call(relay, 'thread.meta', unhex(id)), access })), signal)
  return results.map((bytes) => parseResources<typeof ThreadMetaSchema.$inferType>(bytes, ThreadMetaSchema))
}

export async function readPosts(relay: Relay, identity: Identity, ids: string[], access: Access, signal?: AbortSignal) {
  const results = await query(relay, identity, ids.map((id) => ({ request: call(relay, 'post.get', unhex(id)), access })), signal)
  return results.map((bytes) => parseResources<PostPageEntity>(bytes, PostPageSchema))
}

export function readUser(
  relay: Relay,
  identity: Identity,
  access: Access,
): Promise<UserEntity | null> {
  return readRaw<UserEntity | null>(
    relay,
    identity,
    call(relay, 'user.get', new Uint8Array()),
    access,
    bcs.option(UserEntitySchema),
  )
}

export async function readPostPowBits(
  relay: Relay,
  identity: Identity,
  boardId: string,
  access: Access,
  isThread: boolean,
  signal?: AbortSignal,
): Promise<number> {
  const [forumBytes, boardBytes, userBytes] = await query(relay, identity, [
    { request: call(relay, 'forum.meta', unhex(EntityId.forum())), access: {} },
    { request: call(relay, 'board.meta', unhex(boardId)), access: {} },
    { request: call(relay, 'user.get', new Uint8Array()), access },
  ], signal)
  const forum = parseResources<ForumEntity>(forumBytes, ForumEntitySchema).view
  const board = parseResources<BoardEntity>(boardBytes, BoardEntitySchema).view
  const user = bcs.option(UserEntitySchema).parse(userBytes)
  const posts = user?.value.$kind === 'V2'
    ? BigInt(user.value.V2.board_counters.get(board.key.slug)?.posts ?? 0)
    : 0n
  const minimum = Math.max(forum.value.V1.pow_bits, board.value.V1.pow_bits)
  if (posts >= NEWCOMER_POST_LIMIT) return isThread ? minimum : 0

  const namespace = 'newcomerpow'
  const id = EntityId.entity(namespace)
  const response = await fetchRelay(relay.endpoint, `/api/debug/entity/${namespace}/${id}`, { signal, cache: 'no-store' })
  if (!response.ok) {
    const error = responseError(response)
    if (error instanceof RequestError && (error.detail.code === 'NotFound' || error.detail.code === 'Server.NotFound')) {
      return minimum
    }
    throw error
  }
  const state = NewcomerPowEntitySchema.parse(response.bytes).value.V1
  const elapsed = BigInt(Math.floor(Date.now() / NEWCOMER_WINDOW_MS)) - BigInt(state.window)
  let bonus = state.bonus_bits
  if (elapsed > 0n && bonus > 0) {
    const quietThreshold = Math.max(Math.ceil(state.baseline_scaled / BASELINE_SCALE), 2)
    const consecutive = state.posts <= quietThreshold ? BigInt(state.quiet_windows) + 1n : 0n
    const steps = (consecutive + elapsed - 1n) / QUIET_WINDOWS_PER_STEP
    bonus = steps >= BigInt(bonus) ? 0 : bonus - Number(steps)
  }
  return Math.min(255, minimum + bonus)
}

function boardPageArgs(id: string, before: BoardCursor | null): Uint8Array {
  return new Uint8Array([...unhex(id), ...bcs.option(BoardCursorSchema).serialize(before).toBytes()])
}

function threadPageArgs(id: string, after: number): Uint8Array {
  return new Uint8Array([...unhex(id), ...u64(after)])
}

export async function getContent(
  relay: Relay,
  hash: string,
  path: ContentPath,
): Promise<Uint8Array | null> {
  const response = await retryFetch(relay.endpoint, () => contentUrl(relay.endpoint, path, hash))
  if (response.status === 404) return null
  if (!response.ok) throw responseError(response)
  return response.bytes
}

export async function getMediaMeta(relay: Relay, hash: string, path: ContentPath): Promise<Media | null> {
  const response = await retryFetch(relay.endpoint, () => contentUrl(relay.endpoint, path, hash, 'metadata'))
  if (response.status === 404) return null
  if (!response.ok) throw responseError(response)
  return MediaMetaSchema.parse(response.bytes)
}

export async function putContent(
  relay: Relay,
  bytes: Uint8Array,
): Promise<string> {
  return putBlob(relay, 'content', bytes)
}

export async function putMedia(
  relay: Relay,
  bytes: Uint8Array,
): Promise<string> {
  return putBlob(relay, 'media', bytes)
}

async function putBlob(
  relay: Relay,
  endpoint: string,
  bytes: Uint8Array,
): Promise<string> {
  const response = await uploadRelay(relay.endpoint, `/api/${endpoint}`, bytes.slice().buffer as ArrayBuffer)
  if (!response.ok) throw responseError(response)
  return hex(response.bytes)
}

function u64(value: number): number[] {
  const out: number[] = []
  let rest = BigInt(value)
  for (let index = 0; index < 8; index += 1) {
    out.push(Number(rest & 0xffn))
    rest >>= 8n
  }
  return out
}
