use std::collections::BTreeSet;

use bytes::Bytes;

use ech_board_entity::{Entity, Stored};
use ech_board_program::context::ServerContext;
use ech_board_program::entity::{Post, PostKey, Thread};
use ech_board_program::types::Hash;

use crate::content::{Key, Kind, Store};
use crate::error::DomainError;
use crate::forum::Forum;
use crate::media::MediaMeta;
use crate::postpart;

const PREAMBLE: &str = "You are an image generation bot on a website. Users tag you with @art. Draw what is asked in the request. The posts in the message are context.";
const IMAGES: &str = "attached images: current post first, then referenced posts in the order below; within a post art first.";
const PROMPT_LIMIT: usize = 32_000;
const REQUEST_LIMIT: usize = 8_000;
const REFERENCE_LIMIT: usize = 4_000;

pub struct ArtSource {
    pub text: Bytes,
    pub media: Vec<Hash>,
    pub forum: Hash,
}

pub struct ArtInput {
    pub prompt: String,
    pub images: Vec<Bytes>,
}

struct Reference {
    number: u64,
    time: u64,
    text: String,
    art: Option<Hash>,
    media: Vec<Hash>,
    banned: Vec<Hash>,
}

struct Source {
    time: u64,
    art: Option<Hash>,
    media: Vec<Hash>,
    banned: Vec<Hash>,
}

pub struct ArtContext<'a> {
    forum: &'a Forum,
    store: &'a Store,
    forum_id: Hash,
    max_images: usize,
}

impl<'a> ArtContext<'a> {
    pub fn new(forum: &'a Forum, store: &'a Store, forum_id: Hash, max_images: usize) -> Self {
        Self {
            forum,
            store,
            forum_id,
            max_images,
        }
    }

    pub async fn build(&self, text: &[u8], media: Vec<Hash>) -> Result<ArtInput, DomainError> {
        let request = postpart::prompt(text)?;
        if request.is_empty() {
            return Err(DomainError::BadRequest("art prompt is empty".to_string()));
        }
        let mut references = self.references(text).await?;
        references.sort_by(|left, right| right.time.cmp(&left.time));
        let (images, counts) = self.images(media, &references).await?;
        let prompt = prompt(&request, &references, &counts);
        Ok(ArtInput { prompt, images })
    }

    async fn references(&self, text: &[u8]) -> Result<Vec<Reference>, DomainError> {
        let mut seen = BTreeSet::new();
        let mut references = Vec::new();
        for reply in postpart::replies(text)? {
            if reply.forum != self.forum_id {
                continue;
            }
            if !seen.insert((reply.board.clone(), reply.post)) {
                continue;
            }
            let id = Post::id(&PostKey {
                board: reply.board,
                number: reply.post,
            });
            let Some(page) = self.forum.post(id).await? else {
                continue;
            };
            let thread: Entity<Thread> = page
                .threads
                .first()
                .ok_or_else(|| DomainError::Internal("post thread is missing".to_string()))
                .and_then(|(_, bytes)| bcs::from_bytes(bytes).map_err(DomainError::from))?;
            if thread.deleted {
                continue;
            }
            let post = &page.view.post;
            if post.deleted {
                continue;
            }
            if page
                .view
                .bans
                .values()
                .flatten()
                .any(|target| *target == post.genesis)
            {
                continue;
            }
            let text = match post.text_hash {
                Some(hash) => {
                    let bytes = self.store.get(Key::new(Kind::Text, hash)).await?;
                    postpart::context_text(&bytes)?
                }
                None => String::new(),
            };
            let time = page
                .transactions
                .iter()
                .find(|(hash, _)| hash == post.genesis.as_array())
                .map(|(_, tx)| ServerContext::decode(&tx.server.ctx).map(|context| context.time))
                .transpose()
                .map_err(|error| DomainError::Internal(error.to_string()))?
                .ok_or_else(|| DomainError::Internal("post transaction is missing".to_string()))?;
            references.push(Reference {
                number: post.key.number,
                time,
                text,
                art: post.art,
                media: post.media_hashes.clone(),
                banned: post.banned_media.clone(),
            });
        }
        Ok(references)
    }

    async fn images(
        &self,
        media: Vec<Hash>,
        references: &[Reference],
    ) -> Result<(Vec<Bytes>, Vec<usize>), DomainError> {
        if self.max_images == 0 {
            return Ok((Vec::new(), vec![0; references.len() + 1]));
        }
        let mut sources = Vec::with_capacity(references.len() + 1);
        sources.push(Source {
            time: u64::MAX,
            art: None,
            media,
            banned: Vec::new(),
        });
        for reference in references {
            sources.push(Source {
                time: reference.time,
                art: reference.art,
                media: reference.media.clone(),
                banned: reference.banned.clone(),
            });
        }
        sources.sort_by(|left, right| right.time.cmp(&left.time));
        let current = sources
            .first()
            .ok_or_else(|| DomainError::Internal("art sources are empty".to_string()))?;
        let current_images = self.count_images(&current.media).await?;
        if current_images > self.max_images {
            return Err(DomainError::BadRequest(format!(
                "too many images for art: {current_images} > {}",
                self.max_images
            )));
        }
        let mut counts = vec![0usize; sources.len()];
        let mut seen = BTreeSet::new();
        let mut images = Vec::new();
        for (index, source) in sources.iter().enumerate() {
            for hash in source
                .art
                .iter()
                .copied()
                .chain(source.media.iter().copied())
            {
                if images.len() == self.max_images {
                    break;
                }
                if source.banned.contains(&hash) || !seen.insert(hash) {
                    continue;
                }
                if !self.is_image(hash).await? {
                    continue;
                }
                images.push(self.store.get(Key::new(Kind::Thumb, hash)).await?);
                counts[index] += 1;
            }
            if images.len() == self.max_images {
                break;
            }
        }
        Ok((images, counts))
    }

    async fn count_images(&self, hashes: &[Hash]) -> Result<usize, DomainError> {
        let mut count = 0;
        for hash in hashes {
            if self.is_image(*hash).await? {
                count += 1;
            }
        }
        Ok(count)
    }

    async fn is_image(&self, hash: Hash) -> Result<bool, DomainError> {
        let bytes = self
            .store
            .get(Key::new(Kind::Media, hash).metadata())
            .await?;
        let meta: MediaMeta = bcs::from_bytes(&bytes)?;
        Ok(meta.thumbnail)
    }
}

fn prompt(request: &str, references: &[Reference], counts: &[usize]) -> String {
    let mut head = String::from(PREAMBLE);
    head.push_str("\n\n");
    head.push_str(IMAGES);
    head.push_str(&format!("\nrequest images: {}", counts[0]));
    let tail = format!("\n\nrequest: {}", truncate(request, REQUEST_LIMIT));
    let blocks = references
        .iter()
        .enumerate()
        .map(|(index, reference)| {
            format!(
                "post: {}\ntext: {}\nimages: {}",
                reference.number,
                truncate(&reference.text, REFERENCE_LIMIT),
                counts[index + 1]
            )
        })
        .collect::<Vec<_>>();
    let budget = PROMPT_LIMIT.saturating_sub(head.len() + tail.len() + 2);
    let context = truncate(&blocks.join("\n\n"), budget);
    let mut prompt = head;
    if !context.is_empty() {
        prompt.push_str("\n\n");
        prompt.push_str(&context);
    }
    prompt.push_str(&tail);
    prompt
}

fn truncate(text: &str, limit: usize) -> String {
    if text.len() <= limit {
        return text.to_string();
    }
    let mut end = limit;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_string()
}
