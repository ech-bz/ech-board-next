use std::collections::{BTreeMap, BTreeSet};

use bcs::to_bytes;
use futures_util::stream::{FuturesUnordered, TryStreamExt};
use serde::{Deserialize, Serialize};

use ech_board_entity::{Entity, Stored};
use ech_board_program::component::bans::Ban;
use ech_board_program::entity::{
    Board, BoardPage, Forum, ForumKey, ForumPage, NewcomerPow, Post, PostPage, PostV1, PostV2, PostV3,
    PostV4, PostV5, Thread, ThreadKey, ThreadMeta, ThreadPage, ThreadPreview,
};
use ech_board_program::error::ForumError;
use ech_board_program::types::Hash;
use ech_db_protocol::error::Reject;
use ech_db_protocol::id::Txid;
use ech_db_protocol::value::Tx;

use crate::content::{Key, Kind, Store};
use crate::db::DbError;
use crate::error::DomainError;
use crate::forum::Forum as ForumApi;
use crate::media::MediaMeta;

#[derive(Serialize, Deserialize)]
pub struct WithResources<T> {
    pub view: T,
    pub contents: BTreeMap<Hash, Option<Vec<u8>>>,
    pub attachments: BTreeMap<Hash, Option<MediaMeta>>,
    pub transactions: BTreeMap<Hash, Tx>,
}

#[derive(Clone, Serialize)]
pub struct BlobPayload {
    pub hash: String,
    pub value: String,
}

#[derive(Clone, Serialize)]
pub struct ResourcesPayload {
    pub contents: Vec<BlobPayload>,
    pub attachments: Vec<BlobPayload>,
    pub transactions: Vec<BlobPayload>,
}

#[derive(Default)]
pub struct Resources {
    pub contents: BTreeSet<Key>,
    pub media: BTreeSet<Key>,
    pub transactions: BTreeSet<Hash>,
    threads: BTreeMap<Hash, Resources>,
}

impl Resources {
    pub fn extend(&mut self, other: &Self) {
        self.contents.extend(other.contents.iter().copied());
        self.media.extend(other.media.iter().copied());
        self.transactions.extend(other.transactions.iter().copied());
        for (id, resources) in &other.threads {
            self.threads.entry(*id).or_default().extend(resources);
        }
    }

    pub fn payload(&self, loaded: &WithResources<()>) -> Result<ResourcesPayload, DomainError> {
        let contents = self
            .contents
            .iter()
            .filter_map(|key| {
                let bytes = loaded.contents.get(&key.hash)?.as_ref()?;
                Some(BlobPayload {
                    hash: hex::encode(key.hash),
                    value: hex::encode(bytes),
                })
            })
            .collect();
        let attachments = self
            .media
            .iter()
            .filter_map(|key| {
                let meta = loaded.attachments.get(&key.hash)?.as_ref()?;
                Some(
                    to_bytes(meta)
                        .map(|value| BlobPayload {
                            hash: hex::encode(key.hash),
                            value: hex::encode(value),
                        })
                        .map_err(DomainError::from),
                )
            })
            .collect::<Result<Vec<_>, DomainError>>()?;
        let transactions = self
            .transactions
            .iter()
            .filter_map(|hash| {
                let tx = loaded.transactions.get(hash)?;
                Some(
                    to_bytes(tx)
                        .map(|value| BlobPayload {
                            hash: hex::encode(hash),
                            value: hex::encode(value),
                        })
                        .map_err(DomainError::from),
                )
            })
            .collect::<Result<Vec<_>, DomainError>>()?;
        Ok(ResourcesPayload {
            contents,
            attachments,
            transactions,
        })
    }

    fn transaction(&mut self, txid: Txid) {
        self.transactions.insert(*txid.as_array());
    }

    fn text(&mut self, kind: Kind, hashes: impl IntoIterator<Item = Hash>) {
        self.contents
            .extend(hashes.into_iter().map(|hash| Key::new(kind, hash)));
    }

    fn media(&mut self, kind: Kind, hashes: impl IntoIterator<Item = Hash>) {
        self.media
            .extend(hashes.into_iter().map(|hash| Key::new(kind, hash)));
    }

    pub async fn path(
        forum: &ForumApi,
        board_id: Hash,
        thread_id: Option<Hash>,
        post_id: Option<Hash>,
    ) -> Result<Self, DomainError> {
        let (board, thread, post) = tokio::try_join!(
            entity::<Board>(forum, board_id),
            async {
                match thread_id {
                    Some(id) => entity::<Thread>(forum, id).await.map(Some),
                    None => Ok(None),
                }
            },
            async {
                match post_id {
                    Some(id) => entity::<Post>(forum, id).await.map(Some),
                    None => Ok(None),
                }
            },
        )?;
        let Some(thread) = thread else {
            return Ok(board.resources());
        };
        if thread.key.board != board.key.slug || thread.deleted {
            return Err(DomainError::NotFound);
        }
        let Some(post) = post else {
            return Ok(thread.resources());
        };
        if post.key.board != board.key.slug || post.thread != thread.key.number || post.deleted {
            return Err(DomainError::NotFound);
        }
        Ok(match &post.value {
            Post::V1(value) => value.resources(),
            Post::V2(value) => value.resources(),
            Post::V3(value) => value.resources(),
            Post::V4(value) => value.resources(),
            Post::V5(value) => value.resources(),
        })
    }

    pub async fn forum(forum: &ForumApi) -> Result<Self, DomainError> {
        Ok(entity::<Forum>(forum, Forum::id(&ForumKey {}))
            .await?
            .resources())
    }

    pub fn decode(namespace: &str, bytes: &[u8]) -> Result<Self, DomainError> {
        Ok(match namespace {
            "post" => migrated::<Post>(bytes)?.resources(),
            "thread" => migrated::<Thread>(bytes)?.resources(),
            "board" => migrated::<Board>(bytes)?.resources(),
            "forum" => migrated::<Forum>(bytes)?.resources(),
            NewcomerPow::NAMESPACE => migrated::<NewcomerPow>(bytes)?.resources(),
            _ => return Err(DomainError::NotFound),
        })
    }

    pub fn resolve_values(
        mut self,
        threads: &BTreeMap<Hash, Vec<u8>>,
    ) -> Result<Self, DomainError> {
        let pending = std::mem::take(&mut self.threads);
        for (id, resources) in pending {
            let bytes = threads.get(&id).ok_or(DomainError::NotFound)?;
            let thread = migrated::<Thread>(bytes)?;
            if !thread.deleted {
                self.extend(&resources);
            }
        }
        Ok(self)
    }

    pub async fn load_page<T>(
        self,
        store: &Store,
        threads: &BTreeMap<Hash, Vec<u8>>,
        transactions: &BTreeMap<Hash, Tx>,
        view: T,
    ) -> Result<WithResources<T>, DomainError> {
        let resources = self.resolve_values(threads)?;
        resources.load_ready(store, transactions, view).await
    }

    pub async fn load_ready<T>(
        &self,
        store: &Store,
        transactions: &BTreeMap<Hash, Tx>,
        view: T,
    ) -> Result<WithResources<T>, DomainError> {
        let transactions = self
            .transactions
            .iter()
            .filter_map(|hash| transactions.get(hash).map(|tx| (*hash, tx.clone())))
            .collect();
        let contents = self
            .contents
            .iter()
            .copied()
            .map(|key| async move {
                Ok::<_, DomainError>((
                    key.hash,
                    store.optional(key).await?.map(|bytes| bytes.to_vec()),
                ))
            })
            .collect::<FuturesUnordered<_>>()
            .try_collect();
        let attachments = self
            .media
            .iter()
            .copied()
            .map(|key| async move { Ok::<_, DomainError>((key.hash, store.metadata(key).await?)) })
            .collect::<FuturesUnordered<_>>()
            .try_collect();
        let (contents, attachments) = tokio::try_join!(contents, attachments)?;
        Ok(WithResources {
            view,
            contents,
            attachments,
            transactions,
        })
    }
}

pub trait PageResources {
    fn resources(&self) -> Resources;
}

impl PageResources for Entity<Forum> {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        resources.transaction(self.genesis);
        resources.text(Kind::Plaintext, self.title_hash);
        resources
    }
}

impl PageResources for Entity<NewcomerPow> {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        resources.transaction(self.genesis);
        resources
    }
}

impl PageResources for Entity<Board> {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        resources.transaction(self.genesis);
        resources.text(Kind::Plaintext, self.description_hash);
        resources.media(Kind::Reaction, self.reactions.iter().copied());
        resources
    }
}

impl PageResources for Entity<Thread> {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        resources.transaction(self.genesis);
        if !self.deleted {
            resources.text(Kind::Plaintext, self.topic_hash);
        }
        resources
    }
}

impl PageResources for ThreadMeta {
    fn resources(&self) -> Resources {
        self.thread.resources()
    }
}

impl PageResources for ThreadPreview {
    fn resources(&self) -> Resources {
        let mut resources = self.thread.resources();
        for post in self.posts.values() {
            if self.thread.deleted {
                resources.transaction(post.genesis);
            } else {
                resources.extend(&post.resources());
            }
        }
        resources
    }
}

impl PageResources for ForumPage {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        for board in &self.boards {
            resources.extend(&board.resources());
        }
        resources
    }
}

impl PageResources for ThreadPage {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        for post in self.posts.values() {
            resources.extend(&post.resources());
        }
        resources
    }
}

impl PageResources for BoardPage {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        for thread in &self.threads {
            resources.extend(&thread.resources());
        }
        resources
    }
}

impl PageResources for PostV1 {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        if self.deleted {
            return resources;
        }
        resources.text(Kind::Text, self.text_hash);
        resources.text(Kind::Plaintext, self.name_hash);
        resources.text(Kind::Plaintext, self.mod_note_hash);
        resources.text(Kind::Plaintext, self.votes.iter().map(|(hash, _)| *hash));
        resources.media(
            Kind::Media,
            self.media_hashes
                .iter()
                .filter(|hash| !self.banned_media.contains(hash))
                .copied(),
        );
        resources
    }
}

impl PageResources for PostV2 {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        if self.deleted {
            return resources;
        }
        resources.text(Kind::Text, self.text_hash);
        resources.text(Kind::Plaintext, self.name_hash);
        resources.text(Kind::Plaintext, self.mod_note_hash);
        resources.text(Kind::Plaintext, self.votes.iter().map(|(hash, _)| *hash));
        resources.media(
            Kind::Media,
            self.media_hashes
                .iter()
                .filter(|hash| !self.banned_media.contains(hash))
                .copied()
                .chain(self.art.filter(|hash| !self.banned_media.contains(hash))),
        );
        resources
    }
}

impl PageResources for PostV3 {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        if self.deleted {
            return resources;
        }
        resources.text(Kind::Text, self.text_hash);
        resources.text(Kind::Plaintext, self.name_hash);
        resources.text(Kind::Plaintext, self.mod_note_hash);
        resources.text(Kind::Plaintext, self.votes.iter().map(|(hash, _)| *hash));
        resources.text(Kind::Plaintext, self.ai);
        resources.media(
            Kind::Media,
            self.media_hashes
                .iter()
                .filter(|hash| !self.banned_media.contains(hash))
                .copied()
                .chain(self.art.filter(|hash| !self.banned_media.contains(hash))),
        );
        resources
    }
}

impl PageResources for PostV4 {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        if self.deleted {
            return resources;
        }
        resources.text(Kind::Text, self.text_hash);
        resources.text(Kind::Plaintext, self.name_hash);
        resources.text(Kind::Plaintext, self.mod_note_hash);
        if let Some(poll) = &self.poll {
            resources.text(Kind::Plaintext, [poll.title_hash]);
            resources.text(Kind::Plaintext, poll.choices.iter().map(|(hash, _)| *hash));
        }
        resources.text(Kind::Plaintext, self.ai);
        resources.media(
            Kind::Media,
            self.media_hashes
                .iter()
                .filter(|hash| !self.banned_media.contains(hash))
                .copied()
                .chain(self.art.filter(|hash| !self.banned_media.contains(hash))),
        );
        resources
    }
}

impl PageResources for PostV5 {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        if self.deleted {
            return resources;
        }
        resources.text(Kind::Text, self.text_hash);
        resources.text(Kind::Plaintext, self.name_hash);
        resources.text(Kind::Plaintext, self.mod_note_hash);
        if let Some(poll) = &self.poll {
            resources.text(Kind::Plaintext, [poll.title_hash]);
            resources.text(Kind::Plaintext, poll.choices.iter().map(|(hash, _)| *hash));
        }
        resources.text(Kind::Plaintext, self.generated_text());
        resources.media(
            Kind::Media,
            self.media_hashes
                .iter()
                .copied()
                .chain(self.generated_image())
                .filter(|hash| !self.banned_media.contains(hash)),
        );
        resources
    }
}

impl PageResources for PostPage {
    fn resources(&self) -> Resources {
        self.post.resources()
    }
}

impl PageResources for Vec<Ban> {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        resources.text(
            Kind::Plaintext,
            self.iter().filter_map(|ban| ban.reason_hash),
        );
        resources
    }
}

impl PageResources for Entity<Post> {
    fn resources(&self) -> Resources {
        let mut resources = Resources::default();
        resources.transaction(self.genesis);
        if !self.deleted {
            let thread = Thread::id(&ThreadKey {
                board: self.key.board.clone(),
                number: self.thread,
            });
            let value = match &self.value {
                Post::V1(value) => value.resources(),
                Post::V2(value) => value.resources(),
                Post::V3(value) => value.resources(),
                Post::V4(value) => value.resources(),
                Post::V5(value) => value.resources(),
            };
            resources.threads.insert(thread, value);
        }
        resources
    }
}

pub(crate) async fn entity<T: Stored>(forum: &ForumApi, id: Hash) -> Result<Entity<T>, DomainError> {
    let bytes = forum
        .call("debug.entity", bcs::to_bytes(&(T::NAMESPACE, id))?)
        .await
        .map_err(|error| match &error {
            DomainError::Db(DbError::Reject(Reject::Application { bytes }))
                if matches!(
                    bcs::from_bytes::<ForumError>(bytes),
                    Ok(ForumError::NotFound)
                ) =>
            {
                DomainError::NotFound
            }
            _ => error,
        })?;
    let entity: Entity<T> = migrated(&bytes)?;
    if entity.id() != id {
        return Err(DomainError::NotFound);
    }
    Ok(entity)
}

fn migrated<T: Stored>(bytes: &[u8]) -> Result<Entity<T>, DomainError> {
    let mut entity: Entity<T> = bcs::from_bytes(bytes)?;
    entity
        .migrate()
        .map_err(|error| DomainError::Store(error.to_string()))?;
    Ok(entity)
}
