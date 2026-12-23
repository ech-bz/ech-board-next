use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use ech_board_entity::{entity, Entity, EntityError, Stored, Upgrade};
use ech_db_guest::{Author, BigMap, Bind, Txid};

use crate::component::bans::{BanScope, Bans};
use crate::component::permissions::Permissions;
use crate::context::{Context, GenerationRequest, ServerContext};
use crate::entity::{transactions, Board, Forum, Page, Poll, Read, Thread, User, Write};
use crate::error::{ForumError, Result};
use crate::types::{Hash, Sid, EDIT_WINDOW_MS};
use crate::Content;

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct PostKey {
    pub number: u64,
    pub board: String,
}

#[entity(PostKey)]
#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub enum Post {
    V1(PostV1),
    V2(PostV2),
    V3(PostV3),
    V4(PostV4),
    V5(PostV5),
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct PostV1 {
    pub thread: u64,
    pub text_hash: Option<Hash>,
    pub media_hashes: Vec<Hash>,
    pub name_hash: Option<Hash>,
    pub deleted: bool,
    pub banned_media: Vec<Hash>,
    pub edited: bool,
    pub multi_vote: bool,
    pub votes: Vec<(Hash, u64)>,
    pub reactions: Vec<(Hash, u64)>,
    pub voted: BigMap<Sid, Vec<Hash>>,
    pub reacted: BigMap<Sid, Hash>,
    pub mod_note_hash: Option<Hash>,
    pub postcount: Option<u64>,
    pub threadcount: Option<u64>,
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct PostV2 {
    pub thread: u64,
    pub text_hash: Option<Hash>,
    pub media_hashes: Vec<Hash>,
    pub name_hash: Option<Hash>,
    pub deleted: bool,
    pub banned_media: Vec<Hash>,
    pub edited: bool,
    pub multi_vote: bool,
    pub votes: Vec<(Hash, u64)>,
    pub reactions: Vec<(Hash, u64)>,
    pub voted: BigMap<Sid, Vec<Hash>>,
    pub reacted: BigMap<Sid, Hash>,
    pub mod_note_hash: Option<Hash>,
    pub postcount: Option<u64>,
    pub threadcount: Option<u64>,
    pub art: Option<Hash>,
}

impl Upgrade<PostV2> for PostV1 {
    fn upgrade(&self) -> std::result::Result<PostV2, EntityError> {
        Ok(PostV2 {
            thread: self.thread,
            text_hash: self.text_hash.clone(),
            media_hashes: self.media_hashes.clone(),
            name_hash: self.name_hash.clone(),
            deleted: self.deleted,
            banned_media: self.banned_media.clone(),
            edited: self.edited,
            multi_vote: self.multi_vote,
            votes: self.votes.clone(),
            reactions: self.reactions.clone(),
            voted: self.voted.clone(),
            reacted: self.reacted.clone(),
            mod_note_hash: self.mod_note_hash.clone(),
            postcount: self.postcount,
            threadcount: self.threadcount,
            art: None,
        })
    }
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct PostV3 {
    pub thread: u64,
    pub text_hash: Option<Hash>,
    pub media_hashes: Vec<Hash>,
    pub name_hash: Option<Hash>,
    pub deleted: bool,
    pub banned_media: Vec<Hash>,
    pub edited: bool,
    pub multi_vote: bool,
    pub votes: Vec<(Hash, u64)>,
    pub reactions: Vec<(Hash, u64)>,
    pub voted: BigMap<Sid, Vec<Hash>>,
    pub reacted: BigMap<Sid, Hash>,
    pub mod_note_hash: Option<Hash>,
    pub postcount: Option<u64>,
    pub threadcount: Option<u64>,
    pub art: Option<Hash>,
    pub ai: Option<Hash>,
}

impl Upgrade<PostV3> for PostV2 {
    fn upgrade(&self) -> std::result::Result<PostV3, EntityError> {
        Ok(PostV3 {
            thread: self.thread,
            text_hash: self.text_hash.clone(),
            media_hashes: self.media_hashes.clone(),
            name_hash: self.name_hash.clone(),
            deleted: self.deleted,
            banned_media: self.banned_media.clone(),
            edited: self.edited,
            multi_vote: self.multi_vote,
            votes: self.votes.clone(),
            reactions: self.reactions.clone(),
            voted: self.voted.clone(),
            reacted: self.reacted.clone(),
            mod_note_hash: self.mod_note_hash.clone(),
            postcount: self.postcount,
            threadcount: self.threadcount,
            art: self.art,
            ai: None,
        })
    }
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct PostV4 {
    pub thread: u64,
    pub text_hash: Option<Hash>,
    pub media_hashes: Vec<Hash>,
    pub name_hash: Option<Hash>,
    pub deleted: bool,
    pub banned_media: Vec<Hash>,
    pub edited: bool,
    pub reactions: Vec<(Hash, u64)>,
    pub voted: BigMap<Sid, Vec<Hash>>,
    pub reacted: BigMap<Sid, Hash>,
    pub mod_note_hash: Option<Hash>,
    pub postcount: Option<u64>,
    pub threadcount: Option<u64>,
    pub art: Option<Hash>,
    pub ai: Option<Hash>,
    pub poll: Option<Poll>,
}

impl Upgrade<PostV4> for PostV3 {
    fn upgrade(&self) -> std::result::Result<PostV4, EntityError> {
        Ok(PostV4 {
            thread: self.thread,
            text_hash: self.text_hash,
            media_hashes: self.media_hashes.clone(),
            name_hash: self.name_hash,
            deleted: self.deleted,
            banned_media: self.banned_media.clone(),
            edited: self.edited,
            reactions: self.reactions.clone(),
            voted: self.voted.clone(),
            reacted: self.reacted.clone(),
            mod_note_hash: self.mod_note_hash,
            postcount: self.postcount,
            threadcount: self.threadcount,
            art: self.art,
            ai: self.ai,
            poll: (!self.votes.is_empty()).then(|| Poll {
                title_hash: Content::hash(b""),
                multiple: self.multi_vote,
                min_posts: 0,
                choices: self.votes.clone(),
            }),
        })
    }
}

#[derive(Bind, Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum PostGeneration {
    Art(Hash),
    Ai(Hash),
    Agi(Hash),
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct PostV5 {
    pub thread: u64,
    pub text_hash: Option<Hash>,
    pub media_hashes: Vec<Hash>,
    pub name_hash: Option<Hash>,
    pub deleted: bool,
    pub banned_media: Vec<Hash>,
    pub edited: bool,
    pub reactions: Vec<(Hash, u64)>,
    pub voted: BigMap<Sid, Vec<Hash>>,
    pub reacted: BigMap<Sid, Hash>,
    pub mod_note_hash: Option<Hash>,
    pub postcount: Option<u64>,
    pub threadcount: Option<u64>,
    pub generation: Option<PostGeneration>,
    pub poll: Option<Poll>,
}

impl PostV5 {
    pub fn generated_image(&self) -> Option<Hash> {
        match self.generation {
            Some(PostGeneration::Art(hash)) => Some(hash),
            _ => None,
        }
    }

    pub fn generated_text(&self) -> Option<Hash> {
        match self.generation {
            Some(PostGeneration::Ai(hash) | PostGeneration::Agi(hash)) => Some(hash),
            _ => None,
        }
    }
}

impl Upgrade<PostV5> for PostV4 {
    fn upgrade(&self) -> std::result::Result<PostV5, EntityError> {
        Ok(PostV5 {
            thread: self.thread,
            text_hash: self.text_hash,
            media_hashes: self.media_hashes.clone(),
            name_hash: self.name_hash,
            deleted: self.deleted,
            banned_media: self.banned_media.clone(),
            edited: self.edited,
            reactions: self.reactions.clone(),
            voted: self.voted.clone(),
            reacted: self.reacted.clone(),
            mod_note_hash: self.mod_note_hash,
            postcount: self.postcount,
            threadcount: self.threadcount,
            generation: self
                .art
                .map(PostGeneration::Art)
                .or_else(|| self.ai.map(PostGeneration::Ai)),
            poll: self.poll.clone(),
        })
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct PostPage {
    pub post: Entity<Post>,
    pub my_reactions: BTreeMap<Hash, Hash>,
    pub bans: BTreeMap<BanScope, Vec<Txid>>,
}

impl Post {
    pub(crate) fn permissions(
        post: &Entity<Post>,
        forum: &Forum,
        board: &Board,
        thread: &Entity<Thread>,
    ) -> Result<Permissions> {
        let permissions = Thread::permissions(thread, forum, board)?;
        if permissions > Permissions::UserSelfMod {
            return Ok(permissions);
        }
        let genesis = post.genesis()?;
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
        thread: &mut Write<Thread>,
        text_hash: Option<Hash>,
        media_hashes: Vec<Hash>,
        name_hash: Option<Hash>,
        poll: Option<Poll>,
    ) -> Result<PostKey> {
        Thread::check_bans(thread)?;
        let forum = Forum::current()?;
        if thread.key.board != board.key.slug {
            return Err(ForumError::NotFound);
        }
        let number = thread.key.number;
        let permissions = Thread::permissions(thread, &forum, board)?;
        if board.readonly && permissions < Permissions::BoardMod {
            return Err(ForumError::BoardReadOnly);
        }
        if thread.closed && permissions < Permissions::ThreadMod {
            return Err(ForumError::ThreadClosed);
        }
        let requests = Context::requests();
        if let Some(generation) = requests.generation {
            thread.check_generation(generation)?;
        }
        if media_hashes.len() > board.max_media as usize {
            return Err(ForumError::TooManyAttachments);
        }
        if let Some(poll) = &poll {
            poll.validate_for_creation()?;
        }
        if text_hash.is_none() && media_hashes.is_empty() && poll.is_none() {
            return Err(ForumError::EmptyPost);
        }
        let has_posts_on_board = User::get()?.is_some_and(|user| {
            user.board_counters
                .get(&board.key.slug)
                .is_some_and(|counters| counters.posts > 0)
        });
        let bump = thread.live_posts()? < board.bump_limit as u64 && !thread.pinned;
        let post_number = board.allocate_post(number, thread.bump, bump && has_posts_on_board)?;
        let is_op = post_number == number;
        if bump && has_posts_on_board {
            thread.bump = post_number;
        }
        let pow_bits = board.pow_bits.max(forum.pow_bits);
        let min_posts = if permissions < Permissions::ThreadMod {
            thread.min_posts
        } else {
            0
        };
        let user = User::record_post(
            board.post_rate_limit_ms,
            pow_bits,
            is_op,
            min_posts,
            !media_hashes.is_empty(),
            board.key.slug.clone(),
        )?;
        let totals = user.total_counters();
        let generation = requests
            .generation
            .zip(Context::generation())
            .map(|(kind, hash)| match kind {
                GenerationRequest::Art => PostGeneration::Art(hash),
                GenerationRequest::Ai => PostGeneration::Ai(hash),
                GenerationRequest::Agi => PostGeneration::Agi(hash),
            });
        let post = Entity::<Post>::insert(
            PostKey {
                board: board.key.slug.clone(),
                number: post_number,
            },
            Post::from(PostV5 {
                thread: number,
                text_hash,
                media_hashes,
                name_hash,
                deleted: false,
                banned_media: Vec::new(),
                edited: false,
                reactions: Vec::new(),
                voted: BigMap::new(),
                reacted: BigMap::new(),
                mod_note_hash: None,
                postcount: requests.postcount.then_some(totals.posts),
                threadcount: requests.postcount.then_some(totals.threads),
                generation,
                poll,
            }),
        )?;
        thread.post_count = thread
            .post_count
            .checked_add(1)
            .ok_or(ForumError::CounterOverflow)?;
        thread.posts.insert(&thread.post_count, &post_number)?;
        if !is_op {
            thread.last_posts.push(post_number);
            if thread.last_posts.len() > 3 {
                thread.last_posts.remove(0);
            }
        }
        thread.save()?;
        board.save()?;
        Ok(post.key)
    }

    pub(crate) fn my_reactions<'a>(
        posts: impl IntoIterator<Item = &'a Entity<Post>>,
    ) -> Result<BTreeMap<Hash, Hash>> {
        if Context::is_server() {
            return Ok(BTreeMap::new());
        }
        let sid = Context::author_sid()?;
        let posts: Vec<_> = posts
            .into_iter()
            .filter(|post| !post.reactions.is_empty())
            .collect();
        let entries: Vec<_> = posts.iter().map(|post| (&post.reacted, &sid)).collect();
        let reactions = BigMap::get_batch(entries.as_slice())?;
        Ok(posts
            .into_iter()
            .zip(reactions)
            .filter_map(|(post, reaction)| reaction.map(|reaction| (Post::id(&post.key), reaction)))
            .collect())
    }

    pub(crate) fn my_votes(keys: Vec<PostKey>) -> Result<BTreeMap<Hash, Vec<Hash>>> {
        let sid = Context::author_sid()?;
        let posts = Entity::<Post>::load_many(&keys)?;
        let posts: Vec<_> = posts
            .iter()
            .flatten()
            .filter(|post| !post.deleted && post.poll.is_some())
            .collect();
        let entries: Vec<_> = posts.iter().map(|post| (&post.voted, &sid)).collect();
        let votes = BigMap::get_batch(entries.as_slice())?;
        Ok(posts
            .into_iter()
            .zip(votes)
            .filter_map(|(post, vote)| vote.map(|choices| (post.id(), choices)))
            .collect())
    }

    pub(crate) fn set_media(post: &mut Entity<Post>, hashes: Vec<Hash>, ban: bool) -> Result<()> {
        let forum = Forum::current()?;
        let board = Board::open(post.key.board.clone())?;
        let thread = Thread::open(post.key.board.clone(), post.thread)?;
        Thread::check_bans(&thread)?;
        let permissions = Self::permissions(post, &forum, &board, &thread)?;
        if permissions < Permissions::ThreadMod && !(ban && permissions >= Permissions::UserSelfMod)
        {
            return Err(ForumError::NotAuthorized);
        }
        if ban {
            for hash in &hashes {
                if !post.media_hashes.contains(hash) && post.generated_image() != Some(*hash) {
                    return Err(ForumError::MediaNotFound);
                }
            }
        }
        for hash in hashes {
            if ban {
                if post.banned_media.contains(&hash) {
                    return Err(ForumError::MediaAlreadyBanned);
                }
                post.banned_media.push(hash);
            } else {
                let index = post
                    .banned_media
                    .iter()
                    .position(|entry| *entry == hash)
                    .ok_or(ForumError::MediaNotBanned)?;
                post.banned_media.remove(index);
            }
        }
        post.save()?;
        Ok(())
    }

    pub(crate) fn get(post: &Read<Post>) -> Result<Page<PostPage>> {
        let entity = (**post).clone();
        let reactions = Post::my_reactions(std::iter::once(&entity))?;
        let forum = Forum::current()?;
        let board = Board::open(entity.key.board.clone())?;
        let thread = Thread::open(entity.key.board.clone(), entity.thread)?;
        let bans = Bans::filter(&forum, &board, &thread, &[entity.genesis])?;
        let transactions = transactions(vec![entity.genesis, thread.genesis])?;
        let entry = (thread.id(), bcs::to_bytes(&thread).expect("thread encodes"));
        Ok(Page {
            view: PostPage {
                post: entity,
                my_reactions: reactions,
                bans,
            },
            threads: vec![entry],
            transactions,
        })
    }

    pub(crate) fn set_text(post: &mut Write<Post>, text_hash: Option<Hash>) -> Result<()> {
        let forum = Forum::current()?;
        let board = Board::open(post.key.board.clone())?;
        let thread = Thread::open(post.key.board.clone(), post.thread)?;
        Thread::check_bans(&thread)?;
        if Self::permissions(post, &forum, &board, &thread)? < Permissions::UserSelfMod {
            return Err(ForumError::NotAuthorized);
        }
        post.text_hash = text_hash;
        post.edited = true;
        if !post.deleted
            && post.text_hash.is_none()
            && post.media_hashes.is_empty()
            && post.poll.is_none()
        {
            Self::set_deleted(post, true)?;
        } else {
            post.save()?;
        }
        Ok(())
    }

    pub(crate) fn set_deleted(post: &mut Write<Post>, deleted: bool) -> Result<()> {
        let forum = Forum::current()?;
        let board = Board::open(post.key.board.clone())?;
        let mut thread = Thread::open(post.key.board.clone(), post.thread)?;
        Thread::check_bans(&thread)?;
        let empty = post.text_hash.is_none() && post.media_hashes.is_empty() && post.poll.is_none();
        if Self::permissions(post, &forum, &board, &thread)? < Permissions::UserSelfMod
            && !(deleted && empty)
        {
            return Err(ForumError::NotAuthorized);
        }
        if post.deleted == deleted {
            return Err(ForumError::NoChange);
        }
        post.deleted = deleted;
        if deleted {
            thread.add_deleted()?;
        } else {
            thread.remove_deleted()?;
        }
        thread.save()?;
        post.save()?;
        Ok(())
    }

    pub(crate) fn vote(post: &mut Write<Post>, choices: Vec<Hash>) -> Result<()> {
        let sid = Context::author_sid()?;
        let thread = Thread::open(post.key.board.clone(), post.thread)?;
        Thread::check_bans(&thread)?;
        if post.deleted {
            return Err(ForumError::PollUnavailable);
        }
        let value: &mut PostV5 = &mut post.value;
        value.poll
            .as_mut()
            .ok_or(ForumError::PollUnavailable)?
            .vote(&value.voted, sid, &thread.key.board, choices)?;
        post.save()?;
        Ok(())
    }

    pub(crate) fn react(post: &mut Write<Post>, old: Option<Hash>, reaction: Hash) -> Result<()> {
        let sid = Context::author_sid()?;
        let board = Board::open(post.key.board.clone())?;
        let thread = Thread::open(post.key.board.clone(), post.thread)?;
        Thread::check_bans(&thread)?;
        if !board.reactions.contains(&reaction) {
            return Err(ForumError::ReactionNotAllowed);
        }
        if post.deleted {
            return Err(ForumError::PostDeleted);
        }
        let previous = post.reacted.get(&sid)?;
        if previous != old {
            return Err(ForumError::ReactionConflict);
        }
        if let Some(previous) = previous {
            let entry = post
                .reactions
                .iter_mut()
                .find(|(hash, _)| *hash == previous)
                .ok_or(ForumError::InvalidReactionCount)?;
            entry.1 = entry
                .1
                .checked_sub(1)
                .ok_or(ForumError::InvalidReactionCount)?;
            if entry.1 == 0 {
                post.reactions.retain(|(hash, _)| *hash != previous);
            }
            post.reacted.remove(&sid)?;
        }
        if previous != Some(reaction) {
            match post
                .reactions
                .iter_mut()
                .find(|(hash, _)| *hash == reaction)
            {
                Some(entry) => {
                    entry.1 = entry.1.checked_add(1).ok_or(ForumError::CounterOverflow)?;
                }
                None => post.reactions.push((reaction, 1)),
            }
            post.reacted.insert(&sid, &reaction)?;
        }
        User::record_reaction(board.key.slug.clone(), board.reaction_rate_limit_ms)?;
        post.save()?;
        Ok(())
    }

    pub(crate) fn ban_media(post: &mut Write<Post>, hashes: Vec<Hash>) -> Result<()> {
        Self::set_media(post, hashes, true)
    }

    pub(crate) fn unban_media(post: &mut Write<Post>, hashes: Vec<Hash>) -> Result<()> {
        Self::set_media(post, hashes, false)
    }

    pub(crate) fn set_mod_note(post: &mut Write<Post>, value: Option<Hash>) -> Result<()> {
        let forum = Forum::current()?;
        let board = Board::open(post.key.board.clone())?;
        let thread = Thread::open(post.key.board.clone(), post.thread)?;
        Thread::check_bans(&thread)?;
        if Thread::permissions(&thread, &forum, &board)? < Permissions::ThreadMod {
            return Err(ForumError::NotAuthorized);
        }
        post.mod_note_hash = value;
        post.save()?;
        Ok(())
    }
}
