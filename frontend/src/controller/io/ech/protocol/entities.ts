import { bcs, type BcsType } from '@mysten/bcs';

type Schema = { name?: string; fields?: Record<string, Schema> }

function struct<T extends Record<string, BcsType<any, any, any>>>(name: string, fields: T) {
  return Object.assign(bcs.struct(name, fields), { fields })
}

function enumeration<T extends Record<string, BcsType<any, any, any> | null>>(name: string, fields: T) {
  return Object.assign(bcs.enum(name, fields), { fields: fields as unknown as Record<string, Schema> })
}

import { EsidSchema, ProofSchema, TxSchema, type Tx, UserPartSchema } from './transactions';

const Hash = bcs.bytes(32)
const bigMap = (name: string) => struct(name, {})

export { TxSchema }
export type { Tx }

const BanSchema = struct('Ban', {
  target: Hash,
  reason_hash: bcs.option(Hash),
  expires: bcs.option(bcs.u64()),
})

export type BanValue = typeof BanSchema.$inferType

export const BanEntriesSchema = bcs.vector(BanSchema)

const BansSchema = struct('Bans', {
  records: bigMap('BigMap<Sid, Vec<Ban>>'),
  targets: bigMap('BigMap<[u8; 32], Sid>'),
})

export const PostKeySchema = struct('PostKey', {
  number: bcs.u64(),
  board: bcs.string(),
})

export const postCreationFunctions = new Set([
  'post.create', 'thread.create', 'post.create_v2', 'thread.create_v2', 'post.import', 'thread.import',
])

export const MyVotesSchema = bcs.map(Hash, bcs.vector(Hash))

const PostV1Schema = struct('PostV1', {
  thread: bcs.u64(),
  text_hash: bcs.option(Hash),
  media_hashes: bcs.vector(Hash),
  name_hash: bcs.option(Hash),
  deleted: bcs.bool(),
  banned_media: bcs.vector(Hash),
  edited: bcs.bool(),
  multi_vote: bcs.bool(),
  votes: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
  reactions: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
  voted: bigMap('BigMap<Sid, Vec<Hash>>'),
  reacted: bigMap('BigMap<Sid, Hash>'),
  mod_note_hash: bcs.option(Hash),
  postcount: bcs.option(bcs.u64()),
  threadcount: bcs.option(bcs.u64()),
})

const PostV2Schema = struct('PostV2', {
  thread: bcs.u64(),
  text_hash: bcs.option(Hash),
  media_hashes: bcs.vector(Hash),
  name_hash: bcs.option(Hash),
  deleted: bcs.bool(),
  banned_media: bcs.vector(Hash),
  edited: bcs.bool(),
  multi_vote: bcs.bool(),
  votes: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
  reactions: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
  voted: bigMap('BigMap<Sid, Vec<Hash>>'),
  reacted: bigMap('BigMap<Sid, Hash>'),
  mod_note_hash: bcs.option(Hash),
  postcount: bcs.option(bcs.u64()),
  threadcount: bcs.option(bcs.u64()),
  art: bcs.option(Hash),
})

const PostV3Schema = struct('PostV3', {
  thread: bcs.u64(),
  text_hash: bcs.option(Hash),
  media_hashes: bcs.vector(Hash),
  name_hash: bcs.option(Hash),
  deleted: bcs.bool(),
  banned_media: bcs.vector(Hash),
  edited: bcs.bool(),
  multi_vote: bcs.bool(),
  votes: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
  reactions: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
  voted: bigMap('BigMap<Sid, Vec<Hash>>'),
  reacted: bigMap('BigMap<Sid, Hash>'),
  mod_note_hash: bcs.option(Hash),
  postcount: bcs.option(bcs.u64()),
  threadcount: bcs.option(bcs.u64()),
  art: bcs.option(Hash),
  ai: bcs.option(Hash),
})

export const PollSchema = struct('Poll', {
  title_hash: Hash,
  multiple: bcs.bool(),
  min_posts: bcs.u64(),
  choices: bcs.vector(bcs.tuple([Hash, bcs.u64()])),
})

const { multi_vote, votes, ...postV4Fields } = PostV3Schema.fields
const PostV4Schema = struct('PostV4', {
  ...postV4Fields,
  poll: bcs.option(PollSchema),
})

const PostGenerationSchema = enumeration('PostGeneration', { Art: Hash, Ai: Hash, Agi: Hash })
const { art, ai, ...postV5Fields } = postV4Fields
const PostV5Schema = struct('PostV5', {
  ...postV5Fields,
  generation: bcs.option(PostGenerationSchema),
  poll: bcs.option(PollSchema),
})

export const ThreadKeySchema = struct('ThreadKey', {
  number: bcs.u64(),
  board: bcs.string(),
})

const threadFields = {
  topic_hash: bcs.option(Hash),
  closed: bcs.bool(),
  pinned: bcs.bool(),
  deleted: bcs.bool(),
  post_count: bcs.u64(),
  deleted_count: bcs.u64(),
  bump: bcs.u64(),
  last_posts: bcs.vector(bcs.u64()),
  admin: bcs.option(EsidSchema),
  moderators: bcs.vector(EsidSchema),
  posts: bigMap('BigMap<u64, u64>'),
  bans: BansSchema,
}

const ThreadV1Schema = struct('ThreadV1', threadFields)

const ThreadV2Schema = struct('ThreadV2', { ...threadFields, min_posts: bcs.u64() })

const ThreadV3Schema = struct('ThreadV3', { ...threadFields, min_posts: bcs.u64(), allow_art: bcs.bool() })

const ThreadV4Schema = struct('ThreadV4', { ...threadFields, min_posts: bcs.u64(), allow_art: bcs.bool(), allow_ai: bcs.bool() })

const ThreadV5Schema = struct('ThreadV5', {
  ...threadFields,
  min_posts: bcs.u64(),
  allow_art: bcs.bool(),
  allow_ai: bcs.bool(),
  allow_agi: bcs.bool(),
})

export const BoardKeySchema = struct('BoardKey', {
  slug: bcs.string(),
})

const BoardV1Schema = struct('BoardV1', {
  description_hash: bcs.option(Hash),
  readonly: bcs.bool(),
  bump_limit: bcs.u32(),
  max_media: bcs.u8(),
  post_rate_limit_ms: bcs.u32(),
  reaction_rate_limit_ms: bcs.u32(),
  pow_bits: bcs.u8(),
  thread_count: bcs.u64(),
  post_count: bcs.u64(),
  pinned: bcs.vector(bcs.u64()),
  reactions: bcs.vector(Hash),
  moderators: bcs.vector(EsidSchema),
  ignore_forum_bans: bcs.bool(),
  order: struct('BoardIndex', { root: bcs.u64(), next_node: bcs.u64() }),
  bans: BansSchema,
})

export const ForumKeySchema = struct('ForumKey', {})

export const TransactionWithResultSchema = struct('TransactionWithResult', {
  tx: TxSchema,
  result: bcs.byteVector(),
})

export type TransactionWithResult = typeof TransactionWithResultSchema.$inferType

const ForumV1Schema = struct('ForumV1', {
  title_hash: bcs.option(Hash),
  pow_bits: bcs.u8(),
  moderators: bcs.vector(EsidSchema),
  bans: BansSchema,
  boards: struct('BigLog<BoardKey>', { entries: bigMap('BigMap<u64, BoardKey>'), length: bcs.u64() }),
})

const HistoryLog = struct('BigLog<[u8; 32]>', {
  entries: bigMap('BigMap<u64, [u8; 32]>'),
  length: bcs.u64().transform({ input: (value: bigint) => value, output: (value) => BigInt(value) }),
})

const entity = <K, V>(key: BcsType<K, any, any>, value: BcsType<V, any, any>) =>
  struct('Entity', { history: HistoryLog, genesis: Hash, key, value })

export const PostEntitySchema = entity(PostKeySchema, enumeration('Post', {
  V1: PostV1Schema, V2: PostV2Schema, V3: PostV3Schema, V4: PostV4Schema, V5: PostV5Schema,
}))
export const ThreadEntitySchema = entity(ThreadKeySchema, enumeration('Thread', {
  V1: ThreadV1Schema, V2: ThreadV2Schema, V3: ThreadV3Schema, V4: ThreadV4Schema, V5: ThreadV5Schema,
}))
export const BoardEntitySchema = entity(BoardKeySchema, enumeration('Board', { V1: BoardV1Schema }))
export const ForumEntitySchema = entity(ForumKeySchema, enumeration('Forum', { V1: ForumV1Schema }))
export const NewcomerPowEntitySchema = entity(ForumKeySchema, enumeration('NewcomerPow', {
  V1: struct('NewcomerPowV1', {
    window: bcs.u64(),
    posts: bcs.u32(),
    baseline_scaled: bcs.u32(),
    bonus_bits: bcs.u8(),
    quiet_windows: bcs.u8(),
  }),
}))

const UserV1Schema = struct('UserV1', {
  post_count: bcs.u64(),
  thread_count: bcs.u64(),
  last_post: bcs.u64(),
  last_reaction: bcs.u64(),
})

const BoardCountersSchema = struct('BoardCounters', {
  posts: bcs.u64(),
  threads: bcs.u64(),
})

const UserV2Schema = struct('UserV2', {
  last_post: bcs.u64(),
  last_reaction: bcs.u64(),
  board_counters: bcs.map(bcs.string(), BoardCountersSchema),
})

export const UserEntitySchema = entity(bcs.bytes(32), enumeration('User', { V1: UserV1Schema, V2: UserV2Schema }))
export type UserEntity = typeof UserEntitySchema.$inferType

export const HistoryPageSchema = struct('HistoryPage', {
  entries: bcs.vector(TxSchema),
  next: bcs.option(bcs.u64().transform({ input: (value: bigint) => value, output: (value) => BigInt(value) })),
  length: bcs.u64().transform({ input: (value: bigint) => value, output: (value) => BigInt(value) }),
})
export type HistoryPage = typeof HistoryPageSchema.$inferType

export const AuthorHistoryPageSchema = struct('AuthorHistoryPage', {
  entries: bcs.vector(TxSchema),
  next: bcs.option(Hash),
  length: bcs.option(bcs.u64().transform({ input: (value: bigint) => value, output: (value) => BigInt(value) })),
})

const schemas = {
  post: PostEntitySchema,
  thread: ThreadEntitySchema,
  board: BoardEntitySchema,
  forum: ForumEntitySchema,
}

export type EntityKind = keyof typeof schemas

export function parseEntity<K extends EntityKind>(
  kind: K,
  bytes: Uint8Array,
): (typeof schemas)[K]['$inferType'] {
  return schemas[kind].parse(bytes) as (typeof schemas)[K]['$inferType']
}

export function decodeEntity(kind: EntityKind, bytes: Uint8Array): unknown {
  return describeEntity(kind, schemas[kind].parse(bytes))
}

function describeEntity(kind: EntityKind, value: unknown): unknown {
  return describe(schemas[kind] as unknown as Schema, value)
}

function describe(schema: Schema | undefined, value: unknown): unknown {
  if (schema?.name?.startsWith('BigMap<')) return schema.name
  if (value === null || typeof value !== 'object' || value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value.map((item) => describe(schema, item))
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    out[key] = describe(schema?.fields?.[key], (value as Record<string, unknown>)[key])
  }
  return out
}

export const TripcodeSchema = struct('Tripcode', {
  secured: bcs.bool(),
  value: bcs.string(),
})

const CONTEXT_MAGIC = Uint8Array.from([0x65, 0x63, 0x68, 0x63, 0x74, 0x78, 0xff, 0xff])

function hasMagic(bytes: Uint8Array): boolean {
  if (bytes.length < CONTEXT_MAGIC.length) return false
  for (let index = 0; index < CONTEXT_MAGIC.length; index++) {
    if (bytes[index] !== CONTEXT_MAGIC[index]) return false
  }
  return true
}

function withMagic(bytes: Uint8Array): Uint8Array {
  const result = new Uint8Array(CONTEXT_MAGIC.length + bytes.length)
  result.set(CONTEXT_MAGIC, 0)
  result.set(bytes, CONTEXT_MAGIC.length)
  return result
}

const UserRequestsLegacySchema = struct('UserRequestsLegacy', {
  geo: bcs.bool(),
  trip: bcs.bool(),
  postcount: bcs.bool(),
})

const UserRequestsV1Schema = struct('UserRequestsV1', {
  geo: bcs.bool(),
  trip: bcs.bool(),
  postcount: bcs.bool(),
  art: bcs.bool(),
})

const UserRequestsV2Schema = struct('UserRequestsV2', {
  geo: bcs.bool(),
  trip: bcs.bool(),
  postcount: bcs.bool(),
  art: bcs.bool(),
  ai: bcs.bool(),
})

const GenerationRequestSchema = enumeration('GenerationRequest', { Art: null, Ai: null, Agi: null })
const UserRequestsV3Schema = struct('UserRequestsV3', {
  geo: bcs.bool(),
  trip: bcs.bool(),
  postcount: bcs.bool(),
  generation: bcs.option(GenerationRequestSchema),
})

export const UserRequestsSchema = enumeration('UserRequests', {
  V1: UserRequestsV1Schema, V2: UserRequestsV2Schema, V3: UserRequestsV3Schema,
})

type GenerationRequest = typeof GenerationRequestSchema.$inferType['$kind']
export type UserRequests = Omit<typeof UserRequestsV3Schema.$inferType, 'generation'> & {
  generation: GenerationRequest | null
}

export function encodeUserRequests(value: UserRequests): Uint8Array {
  const { generation, ...flags } = value
  if (generation === 'Agi') {
    return withMagic(UserRequestsSchema.serialize({ V3: { ...flags, generation: { Agi: true } } }).toBytes())
  }
  return withMagic(UserRequestsSchema.serialize({
    V2: { ...flags, art: generation === 'Art', ai: generation === 'Ai' },
  }).toBytes())
}

export function parseUserRequests(bytes: Uint8Array): UserRequests {
  if (hasMagic(bytes)) {
    const value = UserRequestsSchema.parse(bytes.slice(CONTEXT_MAGIC.length))
    if (value.$kind === 'V3') {
      const { generation, ...flags } = value.V3
      return { ...flags, generation: generation?.$kind ?? null }
    }
    const { geo, trip, postcount, art } = value.$kind === 'V2' ? value.V2 : value.V1
    const ai = value.$kind === 'V2' && value.V2.ai
    if (art && ai) throw new Error('conflicting generation requests')
    return { geo, trip, postcount, generation: art ? 'Art' : ai ? 'Ai' : null }
  }
  const legacy = UserRequestsLegacySchema.parse(bytes)
  return { ...legacy, generation: null }
}

const ServerContextLegacySchema = struct('ServerContextLegacy', {
  time: bcs.u64(),
  country: bcs.option(bcs.u32()),
  trip: bcs.option(TripcodeSchema),
})

const ServerContextV1Schema = struct('ServerContextV1', {
  time: bcs.u64(),
  country: bcs.option(bcs.u32()),
  trip: bcs.option(TripcodeSchema),
  art: bcs.option(Hash),
})

const ServerContextV2Schema = struct('ServerContextV2', {
  time: bcs.u64(),
  country: bcs.option(bcs.u32()),
  trip: bcs.option(TripcodeSchema),
  art: bcs.option(Hash),
  ai: bcs.option(Hash),
})

const ServerContextV3Schema = struct('ServerContextV3', {
  time: bcs.u64(),
  country: bcs.option(bcs.u32()),
  trip: bcs.option(TripcodeSchema),
  generation: bcs.option(Hash),
})

export const ServerContextSchema = enumeration('ServerContext', {
  V1: ServerContextV1Schema, V2: ServerContextV2Schema, V3: ServerContextV3Schema,
})

export type ServerContextView = {
  time: number
  country: number | null
  trip: { secured: boolean; value: string } | null
  generation: string | null
}

export function parseServerContext(bytes: Uint8Array): ServerContextView {
  if (hasMagic(bytes)) {
    const value = ServerContextSchema.parse(bytes.slice(CONTEXT_MAGIC.length))
    const context = value.$kind === 'V3' ? value.V3 : value.$kind === 'V2' ? value.V2 : value.V1
    const hash = value.$kind === 'V3' ? value.V3.generation
      : value.$kind === 'V2' ? value.V2.art ?? value.V2.ai : value.V1.art
    return {
      time: Number(context.time),
      country: context.country,
      trip: context.trip,
      generation: hash ? Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('') : null,
    }
  }
  const context = ServerContextLegacySchema.parse(bytes)
  return {
    time: Number(context.time),
    country: context.country,
    trip: context.trip,
    generation: null,
  }
}

export const ThreadMetaSchema = struct('ThreadMeta', {
  thread: ThreadEntitySchema,
  page_size: bcs.u64(),
})

export const BanScopeSchema = bcs.enum('BanScope', {
  Thread: null,
  Board: null,
  Forum: null,
})

export type BanScopeValue = typeof BanScopeSchema.$inferType

export const BanMapSchema = bcs.map(BanScopeSchema, bcs.vector(Hash))

export type BanMapValue = typeof BanMapSchema.$inferType

export const PostPageSchema = struct('PostPage', {
  post: PostEntitySchema,
  my_reactions: bcs.map(Hash, Hash),
  bans: BanMapSchema,
})

export const ThreadPageSchema = struct('ThreadPage', {
  my_reactions: bcs.map(Hash, Hash),
  bans: BanMapSchema,
  posts: bcs.map(bcs.u64(), PostEntitySchema),
  next: bcs.option(bcs.u64()),
})

export const ThreadPreviewSchema = struct('ThreadPreview', {
  thread: ThreadEntitySchema,
  posts: bcs.map(bcs.u64(), PostEntitySchema),
})

export const BoardCursorSchema = struct('BoardCursor', {
  root: bcs.u64(),
  before: struct('BoardOrderKey', {
    bump: bcs.u64(),
    thread: bcs.u64(),
  }),
  pinned: bcs.vector(bcs.u64()),
})

export const BoardPageSchema = struct('BoardPage', {
  my_reactions: bcs.map(Hash, Hash),
  bans: BanMapSchema,
  threads: bcs.vector(ThreadPreviewSchema),
  next: bcs.option(BoardCursorSchema),
})

export const ForumPageSchema = struct('ForumPage', {
  boards: bcs.vector(BoardEntitySchema),
})

export type PostEntity = typeof PostEntitySchema.$inferType
export type ThreadEntity = typeof ThreadEntitySchema.$inferType
export type BoardEntity = typeof BoardEntitySchema.$inferType
export type ForumEntity = typeof ForumEntitySchema.$inferType
export type ThreadMetaEntity = typeof ThreadMetaSchema.$inferType
export type ThreadPageEntity = typeof ThreadPageSchema.$inferType
export type ThreadPreviewEntity = typeof ThreadPreviewSchema.$inferType
export type BoardPageEntity = typeof BoardPageSchema.$inferType
export type ForumPageEntity = typeof ForumPageSchema.$inferType

export type PostPageEntity = typeof PostPageSchema.$inferType
