use std::collections::HashSet;

use ech_db_guest::{BigMap, Bind};
use serde::{Deserialize, Serialize};

use crate::entity::User;
use crate::error::{ForumError, Result};
use crate::types::{Hash, Sid};

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct Poll {
    pub title_hash: Hash,
    pub multiple: bool,
    pub min_posts: u64,
    pub choices: Vec<(Hash, u64)>,
}

impl Poll {
    pub(crate) fn validate_for_creation(&self) -> Result<()> {
        if !(2..=16).contains(&self.choices.len()) {
            return Err(ForumError::InvalidPollSize);
        }
        let mut seen = HashSet::new();
        for (hash, count) in &self.choices {
            if !seen.insert(hash) {
                return Err(ForumError::DuplicatePollChoice);
            }
            if *count != 0 {
                return Err(ForumError::NonZeroInitialVotes);
            }
        }
        Ok(())
    }

    pub(crate) fn vote(
        &mut self,
        voted: &BigMap<Sid, Vec<Hash>>,
        sid: Sid,
        board: &str,
        choices: Vec<Hash>,
    ) -> Result<()> {
        if self.choices.len() < 2 {
            return Err(ForumError::PollUnavailable);
        }
        if choices.is_empty() || (!self.multiple && choices.len() != 1) {
            return Err(ForumError::InvalidVoteCount);
        }
        if choices.iter().collect::<HashSet<_>>().len() != choices.len() {
            return Err(ForumError::DuplicatePollChoice);
        }
        if voted.get(&sid)?.is_some() {
            return Err(ForumError::AlreadyVoted);
        }
        if self.min_posts != 0 {
            let posts = User::get_by(sid)?.map_or(0, |user| {
                user.board_counters
                    .get(board)
                    .map_or(0, |counters| counters.posts)
            });
            if posts < self.min_posts {
                return Err(ForumError::NotEnoughPostsToVote);
            }
        }
        for choice in &choices {
            let entry = self
                .choices
                .iter_mut()
                .find(|(hash, _)| hash == choice)
                .ok_or(ForumError::InvalidPollChoice)?;
            entry.1 = entry.1.checked_add(1).ok_or(ForumError::CounterOverflow)?;
        }
        voted.insert(&sid, &choices)?;
        Ok(())
    }
}
