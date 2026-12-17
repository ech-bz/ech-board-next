use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use ech_board_entity::{entity, profile, Entity, EntityError, Upgrade};
use ech_db_guest::Author;
use ech_db_guest::BigMap;
use ech_db_guest::Bind;
use ech_db_guest::Txid;

use crate::component::bans::{Ban, BanScope, Bans, BansGate};
use crate::component::board_index::BoardOrderKey;
use crate::component::permissions::Permissions;
use crate::context::{Context, GenerationRequest, ServerContext};
use crate::entity::{transactions, Board, Forum, Page, Poll, Post, PostKey, Read, User, Write};
use crate::error::{ForumError, Result};
use crate::types::{Esid, Hash, EDIT_WINDOW_MS};

pub const PAGE_POSTS: u64 = 1024;

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ThreadKey {
    pub number: u64,
    pub board: String,
}

#[entity(ThreadKey)]
#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub enum Thread {
    V1(ThreadV1),
    V2(ThreadV2),
    V3(ThreadV3),
    V4(ThreadV4),
    V5(ThreadV5),
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ThreadV1 {
    pub topic_hash: Option<Hash>,
    pub closed: bool,
    pub pinned: bool,
    pub deleted: bool,
    pub post_count: u64,
    pub deleted_count: u64,
    pub bump: u64,
    pub last_posts: Vec<u64>,
    pub admin: Option<Esid>,
    pub moderators: Vec<Esid>,
    pub posts: BigMap<u64, u64>,
    pub bans: Bans,
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ThreadV2 {
    pub topic_hash: Option<Hash>,
    pub closed: bool,
    pub pinned: bool,
    pub deleted: bool,
    pub post_count: u64,
    pub deleted_count: u64,
    pub bump: u64,
    pub last_posts: Vec<u64>,
    pub admin: Option<Esid>,
    pub moderators: Vec<Esid>,
    pub posts: BigMap<u64, u64>,
    pub bans: Bans,
    pub min_posts: u64,
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ThreadV3 {
    pub topic_hash: Option<Hash>,
    pub closed: bool,
    pub pinned: bool,
    pub deleted: bool,
    pub post_count: u64,
    pub deleted_count: u64,
    pub bump: u64,
    pub last_posts: Vec<u64>,
    pub admin: Option<Esid>,
    pub moderators: Vec<Esid>,
    pub posts: BigMap<u64, u64>,
    pub bans: Bans,
    pub min_posts: u64,
    pub allow_art: bool,
}

impl Upgrade<ThreadV3> for ThreadV2 {
    fn upgrade(&self) -> std::result::Result<ThreadV3, EntityError> {
        Ok(ThreadV3 {
            topic_hash: self.topic_hash.clone(),
            closed: self.closed,
            pinned: self.pinned,
            deleted: self.deleted,
            post_count: self.post_count,
            deleted_count: self.deleted_count,
            bump: self.bump,
            last_posts: self.last_posts.clone(),
            admin: self.admin.clone(),
            moderators: self.moderators.clone(),
            posts: self.posts.clone(),
            bans: self.bans.clone(),
            min_posts: self.min_posts,
            allow_art: true,
        })
    }
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ThreadV4 {
    pub topic_hash: Option<Hash>,
    pub closed: bool,
    pub pinned: bool,
    pub deleted: bool,
    pub post_count: u64,
    pub deleted_count: u64,
    pub bump: u64,
    pub last_posts: Vec<u64>,
    pub admin: Option<Esid>,
    pub moderators: Vec<Esid>,
    pub posts: BigMap<u64, u64>,
    pub bans: Bans,
    pub min_posts: u64,
    pub allow_art: bool,
    pub allow_ai: bool,
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ThreadV5 {
    pub topic_hash: Option<Hash>,
    pub closed: bool,
    pub pinned: bool,
    pub deleted: bool,
    pub post_count: u64,
    pub deleted_count: u64,
    pub bump: u64,
    pub last_posts: Vec<u64>,
    pub admin: Option<Esid>,
    pub moderators: Vec<Esid>,
    pub posts: BigMap<u64, u64>,
    pub bans: Bans,
    pub min_posts: u64,
    pub allow_art: bool,
    pub allow_ai: bool,
    pub allow_agi: bool,
}

impl ThreadV5 {
    pub fn check_generation(&self, generation: GenerationRequest) -> Result<()> {
        match generation {
            GenerationRequest::Art if !self.allow_art => Err(ForumError::ArtForbidden),
            GenerationRequest::Ai if !self.allow_ai => Err(ForumError::AiForbidden),
            GenerationRequest::Agi if !self.allow_agi => Err(ForumError::AgiForbidden),
            _ => Ok(()),
        }
    }
}

impl Upgrade<ThreadV5> for ThreadV4 {
    fn upgrade(&self) -> std::result::Result<ThreadV5, EntityError> {
        Ok(ThreadV5 {
            topic_hash: self.topic_hash,
            closed: self.closed,
            pinned: self.pinned,
            deleted: self.deleted,
            post_count: self.post_count,
            deleted_count: self.deleted_count,
            bump: self.bump,
            last_posts: self.last_posts.clone(),
            admin: self.admin.clone(),
            moderators: self.moderators.clone(),
            posts: self.posts.clone(),
            bans: self.bans.clone(),
            min_posts: self.min_posts,
            allow_art: self.allow_art,
            allow_ai: self.allow_ai,
            allow_agi: self.allow_ai,
        })
    }
}

impl Upgrade<ThreadV4> for ThreadV3 {
    fn upgrade(&self) -> std::result::Result<ThreadV4, EntityError> {
        Ok(ThreadV4 {
            topic_hash: self.topic_hash.clone(),
            closed: self.closed,
            pinned: self.pinned,
            deleted: self.deleted,
            post_count: self.post_count,
            deleted_count: self.deleted_count,
            bump: self.bump,
            last_posts: self.last_posts.clone(),
            admin: self.admin.clone(),
            moderators: self.moderators.clone(),
            posts: self.posts.clone(),
            bans: self.bans.clone(),
            min_posts: self.min_posts,
            allow_art: self.allow_art,
            allow_ai: true,
        })
    }
}
impl Upgrade<ThreadV2> for ThreadV1 {
    fn upgrade(&self) -> std::result::Result<ThreadV2, EntityError> {
        Ok(ThreadV2 {
            topic_hash: self.topic_hash.clone(),
            closed: self.closed,
            pinned: self.pinned,
            deleted: self.deleted,
            post_count: self.post_count,
            deleted_count: self.deleted_count,
            bump: self.bump,
            last_posts: self.last_posts.clone(),
            admin: self.admin.clone(),
            moderators: self.moderators.clone(),
            posts: self.posts.clone(),
            bans: self.bans.clone(),
            min_posts: 0,
        })
    }
}
#[derive(Serialize, Deserialize, Clone)]
pub struct ThreadPage {
    pub my_reactions: BTreeMap<Hash, Hash>,
    pub bans: BTreeMap<BanScope, Vec<Txid>>,
    pub posts: BTreeMap<u64, Entity<Post>>,
    pub next: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ThreadMeta<T = Entity<Thread>> {
    pub thread: T,
    pub page_size: u64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ThreadPreview {
    pub thread: Entity<Thread>,
    pub posts: BTreeMap<u64, Entity<Post>>,
}

impl Thread {
    pub(crate) fn permissions(
        thread: &Entity<Thread>,
        forum: &Forum,
        board: &Board,
    ) -> Result<Permissions> {
        let permissions = board.permissions(forum);
        if permissions != Permissions::User {
            return Ok(permissions);
        }
        if let Some(admin) = &thread.admin {
            if Context::is_author(admin) {
                return Ok(Permissions::ThreadAdmin);
            }
        }
        if Context::is_author_any(&thread.moderators) {
            return Ok(Permissions::ThreadMod);
        }
        let genesis = thread.genesis()?;
        if let Author::User { esid, .. } = &genesis.user.author {
            let created = ServerContext::decode(&genesis.server.ctx)?.time;
            let now = Context::time();
            if Context::is_author(esid) && now >= created && now - created <= EDIT_WINDOW_MS {
                return Ok(Permissions::UserSelfMod);
            }
        }
        Ok(Permissions::User)
    }

    pub(crate) fn create_v2(
        board: &mut Write<Board>,
        topic_hash: Option<Hash>,
        text_hash: Option<Hash>,
        media_hashes: Vec<Hash>,
        name_hash: Option<Hash>,
        poll: Option<Poll>,
        self_admin: bool,
    ) -> Result<ThreadKey> {
        User::record_thread(board.key.slug.clone())?;
        if board.max_media != 0 && media_hashes.is_empty() {
            return Err(ForumError::PostRequiresMedia);
        }
        let admin = if self_admin {
            Some(Context::esid()?)
        } else {
            None
        };
        let number = board
            .post_count
            .checked_add(1)
            .ok_or(ForumError::CounterOverflow)?;
        let mut thread = Write::from(Entity::<Self>::insert(
            ThreadKey {
                board: board.key.slug.clone(),
                number,
            },
            Thread::from(ThreadV5 {
                topic_hash,
                closed: false,
                pinned: false,
                deleted: false,
                post_count: 0,
                deleted_count: 0,
                bump: number,
                last_posts: Vec::new(),
                admin,
                moderators: Vec::new(),
                posts: BigMap::new(),
                bans: Bans::default(),
                min_posts: 0,
                allow_art: true,
                allow_ai: true,
                allow_agi: true,
            }),
        )?);
        board.thread_count = board
            .thread_count
            .checked_add(1)
            .ok_or(ForumError::CounterOverflow)?;
        board
            .order
            .replace(None, BoardOrderKey::new(number, number))?;
        Post::create_v2(
            board,
            &mut thread,
            text_hash,
            media_hashes,
            name_hash,
            poll,
        )?;
        Ok(thread.key.clone())
    }

    pub(crate) fn previews(threads: Vec<Entity<Thread>>) -> Result<Vec<ThreadPreview>> {
        let keys: Vec<PostKey> = threads
            .iter()
            .flat_map(|thread| {
                std::iter::once(thread.key.number)
                    .chain(thread.last_posts.iter().copied())
                    .map(|number| PostKey {
                        board: thread.key.board.clone(),
                        number,
                    })
            })
            .collect();
        let mut loaded = Entity::<Post>::load_many(&keys)?.into_iter();
        threads
            .into_iter()
            .map(|thread| {
                let mut posts = BTreeMap::new();
                for _ in 0..=thread.last_posts.len() {
                    let post = loaded.next().flatten().ok_or(ForumError::NotFound)?;
                    posts.insert(post.key.number, post);
                }
                Ok(ThreadPreview { thread, posts })
            })
            .collect()
    }

    pub(crate) fn check_bans(thread: &Entity<Thread>) -> Result<()> {
        let board = Board::open(thread.key.board.clone())?;
        let forum = Forum::current()?;
        let permissions = Self::permissions(thread, &forum, &board)?;
        let mut bans = Vec::new();
        if permissions < Permissions::ThreadAdmin {
            bans.push(&thread.bans);
        }
        if permissions < Permissions::ForumMod {
            bans.push(&board.bans);
        }
        if !board.ignore_forum_bans {
            bans.push(&forum.bans);
        }
        bans.check_bans()
    }

    pub(crate) fn meta(thread: &Read<Thread>) -> Result<Page<ThreadMeta>> {
        let entity = (**thread).clone();
        let transactions = transactions(vec![entity.genesis])?;
        Ok(Page {
            view: ThreadMeta {
                thread: entity,
                page_size: PAGE_POSTS,
            },
            threads: Vec::new(),
            transactions,
        })
    }

    pub(crate) fn open(board: String, number: u64) -> Result<Entity<Thread>> {
        Ok(Entity::<Self>::load(&ThreadKey { board, number })?)
    }

    pub(crate) fn live_posts(&self) -> Result<u64> {
        self.post_count
            .checked_sub(self.deleted_count)
            .ok_or(ForumError::CounterOverflow)
    }

    pub(crate) fn add_deleted(&mut self) -> Result<()> {
        self.deleted_count = self
            .deleted_count
            .checked_add(1)
            .ok_or(ForumError::CounterOverflow)?;
        Ok(())
    }

    pub(crate) fn remove_deleted(&mut self) -> Result<()> {
        self.deleted_count = self
            .deleted_count
            .checked_sub(1)
            .ok_or(ForumError::CounterOverflow)?;
        Ok(())
    }

    pub(crate) fn page(thread: &Read<Thread>, after: u64) -> Result<Page<ThreadPage>> {
        let end = thread.post_count.min(after.saturating_add(PAGE_POSTS));
        let count = end.saturating_sub(after) as usize;
        let before = end.checked_add(1);
        let entries = thread.posts.range(Some(&after), before.as_ref(), count)?;
        if entries.len() != count {
            return Err(ForumError::MissingPostIndex);
        }
        let mut keys = Vec::with_capacity(count);
        for (offset, (sequence, number)) in entries.into_iter().enumerate() {
            if sequence != after + offset as u64 + 1 {
                return Err(ForumError::MissingPostIndex);
            }
            keys.push(PostKey {
                board: thread.key.board.clone(),
                number,
            });
        }
        let loaded = Entity::<Post>::load_many(&keys)?;
        let posts = profile::measure("page_assemble", || {
            let mut posts = BTreeMap::new();
            for post in loaded {
                let post = post.ok_or(ForumError::NotFound)?;
                posts.insert(post.key.number, post);
            }
            Ok::<_, ForumError>(posts)
        })?;
        let next = (end < thread.post_count).then_some(end);
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        let targets: Vec<Txid> = posts.values().map(|post| post.genesis).collect();
        let bans = Bans::filter(&forum, &board, &**thread, &targets)?;
        let mut txids: Vec<Txid> = Vec::with_capacity(posts.len() + 1);
        txids.push(thread.genesis);
        for post in posts.values() {
            txids.push(post.genesis);
        }
        let transactions = transactions(txids)?;
        let entity = (**thread).clone();
        let entry = (entity.id(), bcs::to_bytes(&entity).expect("thread encodes"));
        Ok(Page {
            view: ThreadPage {
                my_reactions: Post::my_reactions(posts.values())?,
                bans,
                posts,
                next,
            },
            threads: vec![entry],
            transactions,
        })
    }
    pub(crate) fn set_closed(thread: &mut Write<Thread>, value: bool) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.closed = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_pinned(thread: &mut Write<Thread>, value: bool) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let mut board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::BoardMod {
            return Err(ForumError::NotAuthorized);
        }
        if value {
            board.pin(thread.key.number)?;
        } else {
            board.unpin(thread.key.number);
        }
        thread.pinned = value;
        board.save()?;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_deleted(thread: &mut Write<Thread>, value: bool) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.deleted = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_topic(thread: &mut Write<Thread>, value: Option<Hash>) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::UserSelfMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.topic_hash = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_min_posts(thread: &mut Write<Thread>, value: u64) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.min_posts = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_allow_art(thread: &mut Write<Thread>, value: bool) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.allow_art = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_allow_ai(thread: &mut Write<Thread>, value: bool) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.allow_ai = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_allow_agi(thread: &mut Write<Thread>, value: bool) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.allow_agi = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn set_admin(thread: &mut Write<Thread>, value: Option<Esid>) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadAdmin {
            return Err(ForumError::NotAuthorized);
        }
        thread.admin = value;
        thread.save()?;
        Ok(())
    }

    pub(crate) fn add_moderator(thread: &mut Write<Thread>, member: Esid) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadAdmin {
            return Err(ForumError::NotAuthorized);
        }
        if !thread.moderators.contains(&member) {
            thread.moderators.push(member);
        }
        thread.save()?;
        Ok(())
    }

    pub(crate) fn remove_moderator(thread: &mut Write<Thread>, member: Esid) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadAdmin {
            return Err(ForumError::NotAuthorized);
        }
        thread.moderators.retain(|entry| *entry != member);
        thread.save()?;
        Ok(())
    }

    pub(crate) fn ban(
        thread: &mut Write<Thread>,
        target: Txid,
        reason_hash: Option<Hash>,
        expires: Option<u64>,
    ) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        let now = Context::time();
        if expires.is_some_and(|expires| expires <= now) {
            return Err(ForumError::InvalidBanExpiry);
        }
        thread.bans.ban(
            Ban {
                target,
                reason_hash,
                expires,
            },
            now,
        )?;
        Ok(())
    }

    pub(crate) fn unban(thread: &mut Write<Thread>, target: Txid) -> Result<()> {
        Self::check_bans(thread)?;
        let forum = Forum::current()?;
        let board = Board::open(thread.key.board.clone())?;
        if Self::permissions(thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        thread.bans.unban(target)?;
        Ok(())
    }

    pub(crate) fn ban_list(
        thread: &Read<Thread>,
        after: Option<Txid>,
        limit: u32,
    ) -> Result<Vec<Ban>> {
        thread.bans.list(after.as_ref(), limit as usize)
    }
}
