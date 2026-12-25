import type { ContentPath } from '../../../model/content/content'
import { cleanHex } from '../../../model/content/hex'
import { bcs } from '@mysten/bcs'

import type { Poll } from '../../../model/entities/post'
import type { SessionState } from '../../../model/state/session'
import { Identity, randomTweak } from '../crypto/identity'
import { ArgumentSchemas, PostCreateV2Arguments, ThreadCreateV2Arguments } from './protocol/arguments'
import { MyVotesSchema, type BoardPageEntity, type PollSchema, type PostKeySchema, type PostPageEntity, type ThreadPageEntity, type TransactionWithResult, type UserEntity, type UserRequests } from './protocol/entities'
import type { BoardCursor } from '../../../model/entities/board'
import { EntityId } from './protocol/entityId'
import { EsidSchema, type Esid, type Media, type Resources, type UserPart } from './protocol/transactions'
import * as relay from './relay'

const Hash = bcs.bytes(32)
const hashList = bcs.vector(Hash)
const EsidField = EsidSchema

export type Call = {
  function: string
  args: Uint8Array
  decryptions: Esid[]
  hasAttachments?: boolean
}

const optionalHash = (value: string | null): Uint8Array | null =>
  value === null ? null : relay.unhex(cleanHex(value))
const hashBytes = (value: string): Uint8Array => relay.unhex(cleanHex(value))
const esidBytes = (value: string): Esid => EsidField.parse(relay.unhex(cleanHex(value)))
const encodePoll = (poll: Poll): typeof PollSchema.$inferInput => ({
  title_hash: poll.titleHash,
  choices: poll.choices.map(({ hash, count }) => [hash, count]),
  multiple: poll.multiple,
  min_posts: poll.minPosts,
})

const call = (
  functionName: string,
  args: Uint8Array,
  decryptions: Esid[] = [],
): Call => ({ function: functionName, args, decryptions })

const tuple = (...fields: Parameters<typeof bcs.tuple>[0]) =>
  bcs.tuple(fields)

const withId = (id: string, args: Uint8Array): Uint8Array => {
  const bytes = relay.unhex(cleanHex(id))
  const out = new Uint8Array(32 + args.length)
  out.set(bytes)
  out.set(args, 32)
  return out
}

export const Calls = {
  forum: {
    create: () => call('forum.create', new Uint8Array()),
    set_title: (title: string) =>
      call(
        'forum.set_title',
        withId(EntityId.forum(), tuple(Hash).serialize([hashBytes(title)]).toBytes()),
      ),
    set_pow_bits: (value: number) =>
      call('forum.set_pow_bits', withId(EntityId.forum(), tuple(bcs.u8()).serialize([value]).toBytes())),
    add_moderator: (member: string) =>
      call(
        'forum.add_moderator',
        withId(EntityId.forum(), tuple(EsidField).serialize([esidBytes(member)]).toBytes()),
      ),
    remove_moderator: (member: string) =>
      call(
        'forum.remove_moderator',
        withId(EntityId.forum(), tuple(EsidField).serialize([esidBytes(member)]).toBytes()),
      ),
    ban: (target: string, author: string, reason: string | null, expires: bigint | null) =>
      call(
        'forum.ban',
        withId(
          EntityId.forum(),
          tuple(Hash, bcs.option(Hash), bcs.option(bcs.u64()))
            .serialize([hashBytes(target), optionalHash(reason), expires])
            .toBytes(),
        ),
        [esidBytes(author)],
      ),
    unban: (target: string, author: string) =>
      call(
        'forum.unban',
        withId(EntityId.forum(), tuple(Hash).serialize([hashBytes(target)]).toBytes()),
        [esidBytes(author)],
      ),
    ban_list: (after: string | null, limit: number) =>
      call(
        'forum.ban_list',
        withId(
          EntityId.forum(),
          tuple(bcs.option(Hash), bcs.u32())
            .serialize([after === null ? null : hashBytes(after), limit])
            .toBytes(),
        ),
      ),
  },
  board: {
    create: (slug: string, description: string | null) =>
      call(
        'board.create',
        withId(
          EntityId.forum(),
          tuple(bcs.string(), bcs.option(Hash))
            .serialize([slug, optionalHash(description)])
            .toBytes(),
        ),
      ),
    set_readonly: (id: string, value: boolean) =>
      call('board.set_readonly', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_bump_limit: (id: string, value: number) =>
      call('board.set_bump_limit', withId(id, tuple(bcs.u32()).serialize([value]).toBytes())),
    set_max_media: (id: string, value: number) =>
      call('board.set_max_media', withId(id, tuple(bcs.u8()).serialize([value]).toBytes())),
    set_post_rate_limit: (id: string, value: number) =>
      call('board.set_post_rate_limit', withId(id, tuple(bcs.u32()).serialize([value]).toBytes())),
    set_reaction_rate_limit: (id: string, value: number) =>
      call('board.set_reaction_rate_limit', withId(id, tuple(bcs.u32()).serialize([value]).toBytes())),
    set_pow_bits: (id: string, value: number) =>
      call('board.set_pow_bits', withId(id, tuple(bcs.u8()).serialize([value]).toBytes())),
    set_description: (id: string, value: string | null) =>
      call(
        'board.set_description',
        withId(id, tuple(bcs.option(Hash)).serialize([optionalHash(value)]).toBytes()),
      ),
    set_ignore_forum_bans: (id: string, value: boolean) =>
      call(
        'board.set_ignore_forum_bans',
        withId(id, tuple(bcs.bool()).serialize([value]).toBytes()),
      ),
    set_reactions: (id: string, values: string[]) =>
      call(
        'board.set_reactions',
        withId(id, tuple(hashList).serialize([values.map(hashBytes)]).toBytes()),
      ),
    set_pinned: (id: string, values: number[]) =>
      call(
        'board.set_pinned',
        withId(id, tuple(bcs.vector(bcs.u64())).serialize([values]).toBytes()),
      ),
    add_moderator: (id: string, member: string) =>
      call(
        'board.add_moderator',
        withId(id, tuple(EsidField).serialize([esidBytes(member)]).toBytes()),
      ),
    remove_moderator: (id: string, member: string) =>
      call(
        'board.remove_moderator',
        withId(id, tuple(EsidField).serialize([esidBytes(member)]).toBytes()),
      ),
    ban: (id: string, target: string, author: string, reason: string | null, expires: bigint | null) =>
      call(
        'board.ban',
        withId(
          id,
          tuple(Hash, bcs.option(Hash), bcs.option(bcs.u64()))
            .serialize([hashBytes(target), optionalHash(reason), expires])
            .toBytes(),
        ),
        [esidBytes(author)],
      ),
    unban: (id: string, target: string, author: string) =>
      call(
        'board.unban',
        withId(id, tuple(Hash).serialize([hashBytes(target)]).toBytes()),
        [esidBytes(author)],
      ),
    ban_list: (id: string, after: string | null, limit: number) =>
      call(
        'board.ban_list',
        withId(
          id,
          tuple(bcs.option(Hash), bcs.u32())
            .serialize([after === null ? null : hashBytes(after), limit])
            .toBytes(),
        ),
      ),
  },
  thread: {
    create_v2: (
      id: string,
      topic: string | null,
      textHash: string | null,
      media: string[],
      name: string | null,
      poll: Poll | null,
      selfAdmin: boolean,
    ) => ({
      ...call('thread.create_v2', ThreadCreateV2Arguments.serialize({
        board: hashBytes(id),
        topic_hash: optionalHash(topic),
        text_hash: optionalHash(textHash),
        media_hashes: media.map(hashBytes),
        name_hash: optionalHash(name),
        poll: poll === null ? null : encodePoll(poll),
        self_admin: selfAdmin,
      }).toBytes()),
      hasAttachments: media.length > 0,
    }),
    set_closed: (id: string, value: boolean) =>
      call('thread.set_closed', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_pinned: (id: string, value: boolean) =>
      call('thread.set_pinned', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_deleted: (id: string, value: boolean) =>
      call('thread.set_deleted', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_topic: (id: string, value: string | null) =>
      call(
        'thread.set_topic',
        withId(id, tuple(bcs.option(Hash)).serialize([optionalHash(value)]).toBytes()),
      ),
    set_min_posts: (id: string, value: number) =>
      call('thread.set_min_posts', withId(id, tuple(bcs.u64()).serialize([value]).toBytes())),
    set_allow_art: (id: string, value: boolean) =>
      call('thread.set_allow_art', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_allow_ai: (id: string, value: boolean) =>
      call('thread.set_allow_ai', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_allow_agi: (id: string, value: boolean) =>
      call('thread.set_allow_agi', withId(id, tuple(bcs.bool()).serialize([value]).toBytes())),
    set_admin: (id: string, admin: string | null) =>
      call(
        'thread.set_admin',
        withId(
          id,
          tuple(bcs.option(EsidField))
            .serialize([admin === null ? null : esidBytes(admin)])
            .toBytes(),
        ),
      ),
    add_moderator: (id: string, member: string) =>
      call(
        'thread.add_moderator',
        withId(id, tuple(EsidField).serialize([esidBytes(member)]).toBytes()),
      ),
    remove_moderator: (id: string, member: string) =>
      call(
        'thread.remove_moderator',
        withId(id, tuple(EsidField).serialize([esidBytes(member)]).toBytes()),
      ),
    ban: (id: string, target: string, author: string, reason: string | null, expires: bigint | null) =>
      call(
        'thread.ban',
        withId(
          id,
          tuple(Hash, bcs.option(Hash), bcs.option(bcs.u64()))
            .serialize([hashBytes(target), optionalHash(reason), expires])
            .toBytes(),
        ),
        [esidBytes(author)],
      ),
    unban: (id: string, target: string, author: string) =>
      call(
        'thread.unban',
        withId(id, tuple(Hash).serialize([hashBytes(target)]).toBytes()),
        [esidBytes(author)],
      ),
    ban_list: (id: string, after: string | null, limit: number) =>
      call(
        'thread.ban_list',
        withId(
          id,
          tuple(bcs.option(Hash), bcs.u32())
            .serialize([after === null ? null : hashBytes(after), limit])
            .toBytes(),
        ),
      ),
  },
  post: {
    create_v2: (
      id: string,
      threadId: string,
      textHash: string | null,
      media: string[],
      name: string | null,
      poll: Poll | null,
    ) => ({
      ...call('post.create_v2', PostCreateV2Arguments.serialize({
        board: hashBytes(id),
        thread: hashBytes(threadId),
        text_hash: optionalHash(textHash),
        media_hashes: media.map(hashBytes),
        name_hash: optionalHash(name),
        poll: poll === null ? null : encodePoll(poll),
      }).toBytes()),
      hasAttachments: media.length > 0,
    }),
    get: (id: string) => call('post.get', withId(id, new Uint8Array())),
    set_text: (id: string, value: string | null) =>
      call(
        'post.set_text',
        withId(id, tuple(bcs.option(Hash)).serialize([optionalHash(value)]).toBytes()),
      ),
    set_deleted: (id: string, value: boolean) =>
      call(
        'post.set_deleted',
        withId(id, tuple(bcs.bool()).serialize([value]).toBytes()),
      ),
    ban_media: (id: string, hashes: string[]) =>
      call(
        'post.ban_media',
        withId(id, tuple(hashList).serialize([hashes.map(hashBytes)]).toBytes()),
      ),
    unban_media: (id: string, hashes: string[]) =>
      call(
        'post.unban_media',
        withId(id, tuple(hashList).serialize([hashes.map(hashBytes)]).toBytes()),
      ),
    set_mod_note: (id: string, value: string | null) =>
      call(
        'post.set_mod_note',
        withId(id, tuple(bcs.option(Hash)).serialize([optionalHash(value)]).toBytes()),
      ),
    vote: (id: string, choices: string[]) =>
      call(
        'post.vote',
        withId(id, tuple(hashList).serialize([choices.map(hashBytes)]).toBytes()),
      ),
    react: (id: string, old: string | null, reaction: string) =>
      call(
        'post.react',
        withId(
          id,
          tuple(bcs.option(Hash), Hash)
            .serialize([optionalHash(old), hashBytes(reaction)])
            .toBytes(),
        ),
      ),
  },
}

export class ForumApi {
  constructor(readonly relay: relay.Relay, private readonly state: SessionState) { }

  get root(): Uint8Array {
    return this.relay.root
  }

  txid(user: UserPart): string {
    return relay.txid(this.relay, user)
  }

  get identity(): Identity {
    return Identity.fromHex(this.state.master)
  }

  async append(
    operation: Call,
    blobs: { hash: string; bytes: Uint8Array }[] = [],
    tweak: Uint8Array = randomTweak(),
    onPrepared?: (txid: string) => void,
    requests: UserRequests = relay.NO_REQUESTS,
    trip: string | null = null,
    powBits = 0,
    onProgress?: (loaded: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<{ txid: string; result: Uint8Array }> {
    const identity = this.identity
    const [first] = await relay.submit(
      this.relay,
      identity,
      [
        {
          request: relay.call(this.relay, operation.function, operation.args),
          access: {
            tweak,
            decrypt: [identity.esid(this.relay.root, tweak), ...operation.decryptions],
          },
          requests,
          trip,
          powBits,
          blobs: blobs.map((blob) => blob.bytes),
          hasAttachments: operation.hasAttachments,
        },
      ],
      onPrepared,
      onProgress,
      signal,
    )
    return first
  }

  private access(): relay.Access {
    const tweak = randomTweak()
    return { tweak, decrypt: [this.identity.esid(this.root, tweak)] }
  }

  async query(operations: Call[]): Promise<Uint8Array[]> {
    return relay.query(
      this.relay,
      this.identity,
      operations.map((operation) => ({
        request: relay.call(this.relay, operation.function, operation.args),
        access: { decrypt: operation.decryptions },
      })),
    )
  }

  async transactions(txids: string[], signal?: AbortSignal): Promise<Map<string, TransactionWithResult>> {
    if (!txids.length) return new Map()
    return relay.readTransactions(this.relay, txids.map(hashBytes), signal)
  }

  async myVotes(keys: readonly (typeof PostKeySchema.$inferInput)[]) {
    const args = ArgumentSchemas['post.my_votes'].serialize({ posts: keys }).toBytes()
    const [bytes] = await relay.query(this.relay, this.identity, [{
      request: relay.call(this.relay, 'post.my_votes', args),
      access: this.access(),
    }])
    return MyVotesSchema.parse(bytes)
  }

  async loadContent(hash: string | Uint8Array, path: ContentPath): Promise<Uint8Array | null> {
    const key = typeof hash === 'string' ? cleanHex(hash) : relay.hex(hash)
    return relay.getContent(this.relay, key, path)
  }

  async loadAttachment(hash: string | Uint8Array, path: ContentPath): Promise<Media | null> {
    const key = typeof hash === 'string' ? cleanHex(hash) : relay.hex(hash)
    return relay.getMediaMeta(this.relay, key, path)
  }

  metadata(board?: string, thread?: number) {
    return relay.readMetadata(this.relay, this.identity, {}, board, thread)
  }

  async board(slug: string, before: BoardCursor | null = null): Promise<Resources<BoardPageEntity>> {
    const page = await relay.readBoard(
      this.relay,
      this.identity,
      EntityId.board(slug),
      before,
      this.access(),
    )
    return page
  }

  async threadPages(slug: string, number: number, cursors: number[]): Promise<Resources<ThreadPageEntity>[]> {
    const pages = await relay.readThreadPages(
      this.relay,
      this.identity,
      EntityId.thread(slug, number),
      cursors,
      this.access(),
    )
    return pages
  }

  threadMetadata(ids: string[], signal?: AbortSignal) {
    return relay.readThreadMetadata(this.relay, this.identity, ids, this.access(), signal)
  }

  posts(ids: string[], signal?: AbortSignal) {
    return relay.readPosts(this.relay, this.identity, ids, this.access(), signal)
  }

  async post(id: string): Promise<Resources<PostPageEntity>> {
    const page = await relay.readPost(
      this.relay,
      this.identity,
      relay.unhex(cleanHex(id)),
      this.access(),
    )
    return page
  }

  user(): Promise<UserEntity | null> {
    return relay.readUser(this.relay, this.identity, this.access())
  }

  postPowBits(boardId: string, isThread: boolean, signal?: AbortSignal): Promise<number> {
    return relay.readPostPowBits(this.relay, this.identity, boardId, this.access(), isThread, signal)
  }

}
