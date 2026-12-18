use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use bytes::Bytes;
use ech_board_entity::{Entity, EntityError, Output};
use ech_board_program::context::{ServerContext, ServerContextV3, UserRequests};
use ech_board_program::entity::{Page, Post, PostPage, Thread};
use ech_board_program::error::ForumError;
use ech_board_program::types::Hash;
use ech_board_server::config::{Config, S3Config};
use ech_board_server::content::{Key, Kind, Store};
use ech_board_server::db::{DbClient, DbError};
use ech_board_server::error::DomainError;
use ech_board_server::media::MediaKind;
use ech_db_protocol::error::Reject;
use ech_db_protocol::id::Txid;
use ech_db_protocol::value::{Author, Call, Program, Request, UserPart};
use ech_db_sdk::Domain;
use futures_util::{stream, StreamExt, TryStreamExt};

pub(crate) const POST_BATCH_SIZE: usize = 32;

pub(crate) struct Source {
    db: DbClient,
    domain: Domain,
    content: Store,
}

pub(crate) struct VisiblePost {
    pub number: u64,
    pub text: Option<Bytes>,
    pub generated_text: Option<String>,
    pub generated_image: Option<Hash>,
    pub media: Vec<Hash>,
}

impl Source {
    pub fn new(config_path: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let board = Config::load(&config_path.with_file_name("config.json"))?;
        let s3 = S3Config::load(&config_path.with_file_name("s3_config.json"))?;
        let domain = Domain::new(board.key()?).ok_or("domain key must not be zero")?;
        Ok(Self {
            db: DbClient::new(board.db)?,
            domain,
            content: Store::new(&board.content, &s3)?,
        })
    }

    pub fn forum(&self) -> Hash {
        *self.domain.root().as_array()
    }

    pub async fn text(&self, hash: Hash) -> Result<Bytes, DomainError> {
        self.content.get(Key::new(Kind::Text, hash)).await
    }

    pub async fn posts(
        &self,
        program: Txid,
        ids: impl IntoIterator<Item = Hash>,
    ) -> Result<Vec<Option<VisiblePost>>, DomainError> {
        stream::iter(ids.into_iter().map(|id| self.visible_post(program, id)))
            .buffered(8)
            .try_collect()
            .await
    }

    async fn post(&self, program: Txid, id: Hash) -> Result<Option<Page<PostPage>>, DomainError> {
        let time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let context = ServerContext::from(ServerContextV3 {
            time,
            country: None,
            trip: None,
            generation: None,
        });
        let user = UserPart {
            nonce: [0; 32],
            ctx: UserRequests::default().encode(),
            call: Call {
                program: Program::Txid(program),
                function: "post.get".into(),
                args: id.to_vec(),
            },
            author: Author::Server,
        };
        let request = Request {
            tx: self.domain.sign(user, context.encode())?,
            decryptions: Default::default(),
        };
        let response = self.db.query(&self.domain.root(), &[request]).await;
        let outcomes = match response {
            Ok(outcomes) => outcomes,
            Err(DbError::Reject(Reject::Application { bytes }))
                if matches!(
                    bcs::from_bytes::<ForumError>(&bytes),
                    Ok(ForumError::NotFound | ForumError::Entity(EntityError::NotFound))
                ) =>
            {
                return Ok(None);
            }
            Err(error) => return Err(error.into()),
        };
        let [outcome] = outcomes.as_slice() else {
            return Err(DomainError::Internal("invalid post query response".into()));
        };
        let output: Output = bcs::from_bytes(&outcome.result)?;
        Ok(Some(bcs::from_bytes(&output.result)?))
    }

    async fn public_post(
        &self,
        program: Txid,
        id: Hash,
    ) -> Result<Option<Entity<Post>>, DomainError> {
        let Some(page) = self.post(program, id).await? else {
            return Ok(None);
        };
        let thread: Entity<Thread> = bcs::from_bytes(
            &page
                .threads
                .first()
                .ok_or_else(|| DomainError::Internal("post thread is missing".into()))?
                .1,
        )?;
        let post = &page.view.post;
        if thread.deleted
            || post.deleted
            || page
                .view
                .bans
                .values()
                .flatten()
                .any(|target| *target == post.genesis)
        {
            return Ok(None);
        }
        Ok(Some(page.view.post))
    }

    async fn visible_post(
        &self,
        program: Txid,
        id: Hash,
    ) -> Result<Option<VisiblePost>, DomainError> {
        let Some(post) = self.public_post(program, id).await? else {
            return Ok(None);
        };
        let text = match post.text_hash {
            Some(hash) => Some(self.text(hash).await?),
            None => None,
        };
        let generated_text = match post.generated_text() {
            Some(hash) => Some(
                String::from_utf8_lossy(&self.content.get(Key::new(Kind::Plaintext, hash)).await?)
                    .into_owned(),
            ),
            None => None,
        };
        let is_visible = |hash: &Hash| !post.banned_media.contains(hash);
        Ok(Some(VisiblePost {
            number: post.key.number,
            text,
            generated_text,
            generated_image: post.generated_image().filter(is_visible),
            media: post
                .media_hashes
                .iter()
                .copied()
                .filter(is_visible)
                .collect(),
        }))
    }

    pub(crate) async fn archive_thumbnail(
        &self,
        program: Txid,
        id: Hash,
        hash: Hash,
    ) -> Result<Option<(String, Bytes)>, DomainError> {
        let Some(post) = self.public_post(program, id).await? else {
            return Ok(None);
        };
        if post.banned_media.contains(&hash)
            || (post.generated_image() != Some(hash) && !post.media_hashes.contains(&hash))
        {
            return Ok(None);
        }
        let post_ref = format!("{}/{}", post.key.board, post.key.number);
        Ok(self.thumbnail(hash).await?.map(|image| (post_ref, image)))
    }

    pub async fn thumbnail(&self, hash: Hash) -> Result<Option<Bytes>, DomainError> {
        let meta = self
            .content
            .metadata(Key::new(Kind::Media, hash))
            .await?
            .ok_or(DomainError::NotFound)?;
        if !matches!(meta.kind, MediaKind::Image { .. } | MediaKind::Video { .. }) {
            return Ok(None);
        }
        Ok(Some(self.content.get(Key::new(Kind::Thumb, hash)).await?))
    }
}
