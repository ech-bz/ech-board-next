use ech_board_entity::{entity, Entity, EntityError};
use ech_db_guest::Bind;
use serde::{Deserialize, Serialize};

use crate::entity::ForumKey;
use crate::error::{ForumError, Result};

const WINDOW_MS: u64 = 30_000;
const QUIET_WINDOWS_PER_STEP: u64 = 6;
const SPIKE_BONUS_BITS: u8 = 2;
const MIN_SPIKE_POSTS: u32 = 8;
const BASELINE_SCALE: u32 = 8;

#[entity(ForumKey)]
#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub enum NewcomerPow {
    V1(NewcomerPowV1),
}

#[derive(Bind, Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct NewcomerPowV1 {
    window: u64,
    posts: u32,
    baseline_scaled: u32,
    bonus_bits: u8,
    quiet_windows: u8,
}

impl NewcomerPow {
    pub(crate) fn record(now: u64, minimum: u8, provided: u32) -> Result<()> {
        let window = now / WINDOW_MS;
        let key = ForumKey {};
        match Entity::<Self>::load(&key) {
            Ok(mut state) => {
                state.advance(window);
                state.record_post(minimum, provided)?;
                state.save()?;
            }
            Err(EntityError::NotFound) => {
                let mut state = NewcomerPowV1::new(window);
                state.record_post(minimum, provided)?;
                Entity::<Self>::insert(key, Self::from(state))?;
            }
            Err(error) => return Err(error.into()),
        }
        Ok(())
    }
}

impl NewcomerPowV1 {
    fn new(window: u64) -> Self {
        Self {
            window,
            posts: 0,
            baseline_scaled: 2 * BASELINE_SCALE,
            bonus_bits: 0,
            quiet_windows: 0,
        }
    }

    fn record_post(&mut self, minimum: u8, provided: u32) -> Result<()> {
        let bits = minimum.saturating_add(self.bonus_bits);
        if provided < u32::from(bits) {
            return Err(ForumError::PowDifficultyRequired { bits });
        }
        self.posts = self.posts.saturating_add(1);
        if self.posts == self.spike_threshold() {
            self.bonus_bits = self.bonus_bits.saturating_add(SPIKE_BONUS_BITS);
            self.quiet_windows = 0;
        }
        Ok(())
    }

    fn spike_threshold(&self) -> u32 {
        self.baseline_scaled
            .saturating_mul(3)
            .div_ceil(BASELINE_SCALE)
            .max(MIN_SPIKE_POSTS)
    }

    fn advance(&mut self, window: u64) {
        let elapsed = window.saturating_sub(self.window);
        if elapsed == 0 {
            return;
        }

        if self.bonus_bits == 0 && self.posts < self.spike_threshold() {
            self.baseline_scaled = Self::decay(self.baseline_scaled).saturating_add(self.posts);
            for _ in 1..elapsed {
                if self.baseline_scaled == 0 {
                    break;
                }
                self.baseline_scaled = Self::decay(self.baseline_scaled);
            }
        } else if self.bonus_bits > 0 {
            let quiet_threshold = self.baseline_scaled.div_ceil(BASELINE_SCALE).max(2);
            let consecutive = if self.posts <= quiet_threshold {
                u64::from(self.quiet_windows) + 1
            } else {
                0
            };
            let quiet = consecutive + elapsed - 1;
            let steps = (quiet / QUIET_WINDOWS_PER_STEP).min(u64::from(self.bonus_bits));
            self.bonus_bits -= steps as u8;
            self.quiet_windows = (quiet % QUIET_WINDOWS_PER_STEP) as u8;
        }

        self.window = window;
        self.posts = 0;
    }

    fn decay(baseline_scaled: u32) -> u32 {
        baseline_scaled - baseline_scaled.div_ceil(BASELINE_SCALE)
    }
}
