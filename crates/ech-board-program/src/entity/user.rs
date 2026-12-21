use std::collections::BTreeMap;

use ech_board_entity::{entity, Entity, EntityError, Upgrade};
use ech_db_guest::Bind;
use serde::{Deserialize, Serialize};

use crate::context::{Context, ServerContext};
use crate::entity::NewcomerPow;
use crate::error::{ForumError, Result};
use crate::types::{Esid, Sid};

const NEWCOMER_WINDOW_MS: u64 = 3 * 60 * 60_000;

#[entity(Sid, private)]
#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub enum User {
    V1(UserV1),
    V2(UserV2),
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct UserV1 {
    pub post_count: u64,
    pub thread_count: u64,
    pub last_post: u64,
    pub last_reaction: u64,
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct UserV2 {
    pub last_post: u64,
    pub last_reaction: u64,
    pub board_counters: BTreeMap<String, BoardCounters>,
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug, Default)]
pub struct BoardCounters {
    pub posts: u64,
    pub threads: u64,
}

impl Upgrade<UserV2> for UserV1 {
    fn upgrade(&self) -> std::result::Result<UserV2, EntityError> {
        Ok(UserV2 {
            last_post: self.last_post,
            last_reaction: self.last_reaction,
            board_counters: BTreeMap::new(),
        })
    }
}

impl UserV2 {
    pub(crate) fn total_counters(&self) -> BoardCounters {
        self.board_counters
            .values()
            .fold(BoardCounters::default(), |mut totals, counters| {
                totals.posts += counters.posts;
                totals.threads += counters.threads;
                totals
            })
    }
}

impl User {
    fn leading_zero_bits(hash: &[u8; 32]) -> u32 {
        let mut zeros = 0;
        for byte in hash {
            if *byte != 0 {
                return zeros + byte.leading_zeros();
            }
            zeros += 8;
        }
        zeros
    }

    pub(crate) fn get() -> Result<Option<Entity<Self>>> {
        Self::get_by(Context::author_sid()?)
    }

    pub(super) fn get_by(sid: Sid) -> Result<Option<Entity<Self>>> {
        match Entity::<Self>::load(&sid) {
            Ok(user) => Ok(Some(user)),
            Err(EntityError::NotFound) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    fn is_newcomer(previous: Option<&Entity<Self>>, now: u64) -> Result<bool> {
        let Some(user) = previous else {
            return Ok(true);
        };
        if user.last_post != 0 {
            if now.saturating_sub(user.last_post) >= NEWCOMER_WINDOW_MS {
                return Ok(false);
            }
            let genesis = user.genesis()?;
            let first_post = ServerContext::decode(&genesis.server.ctx)?.time;
            return Ok(now.saturating_sub(first_post) < NEWCOMER_WINDOW_MS);
        }
        Ok(!user
            .board_counters
            .values()
            .any(|counters| counters.posts > 0))
    }

    pub(crate) fn record_post(
        post_rate_limit_ms: u32,
        pow_bits: u8,
        is_op: bool,
        min_posts: u64,
        has_media: bool,
        board: String,
    ) -> Result<Entity<Self>> {
        Self::update(|user, previous| {
            let posts = user
                .board_counters
                .get(&board)
                .map_or(0, |counters| counters.posts);
            if posts < min_posts {
                return Err(ForumError::NotEnoughPosts);
            }
            if has_media && posts == 0 {
                return Err(ForumError::MediaRequiresPost);
            }
            let now = Context::time();
            if now.saturating_sub(user.last_post) < post_rate_limit_ms as u64 {
                return Err(ForumError::RateLimited);
            }
            if Self::is_newcomer(previous, now)? {
                NewcomerPow::record(now, pow_bits, Self::leading_zero_bits(&Context::txid()))?;
            } else if (is_op || posts == 0)
                && Self::leading_zero_bits(&Context::txid()) < u32::from(pow_bits)
            {
                return Err(ForumError::PowRequired);
            }
            user.last_post = now;
            let count = user.board_counters.entry(board).or_default();
            count.posts = count
                .posts
                .checked_add(1)
                .ok_or(ForumError::CounterOverflow)?;
            Ok(())
        })
    }

    pub(crate) fn record_reaction(board: String, rate_limit_ms: u32) -> Result<Entity<Self>> {
        Self::update(|user, _| {
            let posts = user
                .board_counters
                .get(&board)
                .map_or(0, |counters| counters.posts);
            if posts == 0 {
                return Err(ForumError::ReactionRequiresPost);
            }
            let now = Context::time();
            if now.saturating_sub(user.last_reaction) < rate_limit_ms as u64 {
                return Err(ForumError::RateLimited);
            }
            user.last_reaction = now;
            Ok(())
        })
    }

    pub(crate) fn record_thread(board: String) -> Result<Entity<Self>> {
        Self::update(|user, _| {
            let count = user.board_counters.entry(board).or_default();
            count.threads = count
                .threads
                .checked_add(1)
                .ok_or(ForumError::CounterOverflow)?;
            Ok(())
        })
    }

    pub(crate) fn backfill_board_counters(
        esid: Esid,
        counts: Vec<(String, BoardCounters)>,
    ) -> Result<()> {
        if !Context::is_server() {
            return Err(ForumError::NotAuthorized);
        }
        let sid = Context::sid(&esid)?;
        Self::update_with(sid, |user, _| {
            user.board_counters = counts.into_iter().collect();
            Ok(())
        })?;
        Ok(())
    }

    fn update(
        f: impl FnOnce(&mut Self, Option<&Entity<Self>>) -> Result<()>,
    ) -> Result<Entity<Self>> {
        Self::update_with(Context::author_sid()?, f)
    }

    fn update_with(
        sid: Sid,
        f: impl FnOnce(&mut Self, Option<&Entity<Self>>) -> Result<()>,
    ) -> Result<Entity<Self>> {
        let existing = Self::get_by(sid)?;
        let mut value = existing
            .as_ref()
            .map(|user| user.value.clone())
            .unwrap_or_else(|| {
                Self::from(UserV2 {
                    last_post: 0,
                    last_reaction: 0,
                    board_counters: BTreeMap::new(),
                })
            });
        f(&mut value, existing.as_ref())?;
        match existing {
            Some(mut user) => {
                user.value = value;
                user.save()?;
                Ok(user)
            }
            None => Ok(Entity::<Self>::insert(sid, value)?),
        }
    }
}
