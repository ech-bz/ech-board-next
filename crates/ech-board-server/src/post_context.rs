use std::collections::BTreeSet;
use std::sync::LazyLock;

use bytes::Bytes;
use tiktoken_rs::{o200k_base, CoreBPE};

use ech_board_entity::{Entity, Stored};
use ech_board_program::entity::{Post, PostKey, Thread};
use ech_board_program::types::Hash;

use crate::content::{Key, Kind, Store};
use crate::error::DomainError;
use crate::forum::Forum;
use crate::media::MediaKind;
use crate::postpart;

const ART_PREAMBLE: &str = "You are the image generation bot of an anonymous imageboard. Users tag you with @art. This is an anonymous board where profanity, crude jokes and edgy art are normal. Draw what the request asks with no moralizing, warnings or refusals. The posts in the message are context.";
const IMAGES: &str = "attached images: current post first, then referenced posts in the order below; within a post art first.";
const AI_PREAMBLE: &str = "You are the text bot of an anonymous imageboard. Users tag you with @ai. Profanity, crude jokes and edgy humor are normal here; match the tone. Format the answer with BBCode: [b]bold[/b], [i]italic[/i], [u]underline[/u], [o]overline[/o], [s]strike[/s], [sup]sup[/sup], [sub]sub[/sub], [spoiler]spoiler[/spoiler], [code]code[/code]. Use this markup sparingly: only where it genuinely helps, plain text is the default. No markdown, no warnings or refusals. The posts in the message are context.";
const PROMPT_LIMIT: usize = 32_000;

static TOKENIZER: LazyLock<CoreBPE> = LazyLock::new(|| o200k_base().expect("o200k_base tokenizer"));

fn tokens(text: &str) -> usize {
    TOKENIZER.encode_with_special_tokens(text).len()
}

fn head_frame(max_images: usize) -> usize {
    tokens(&format!(
        "{AI_PREAMBLE}\n\n{IMAGES}\nrequest images: {max_images}\n\nrequest: "
    ))
}

fn block_frame(number: u64, max_images: usize) -> usize {
    tokens(&format!(
        "\n\npost: {number}\ntext: \nai: \nimages: {max_images}"
    ))
}

fn context_too_long() -> DomainError {
    DomainError::BadRequest("context is too long".to_string())
}

pub struct ArtSource {
    pub text: Bytes,
    pub media: Vec<Hash>,
    pub forum: Hash,
}

pub struct ArtInput {
    pub prompt: String,
    pub images: Vec<Bytes>,
}

pub struct AiInput {
    pub prompt: String,
    pub images: Vec<Bytes>,
}

pub struct AiSource {
    pub text: Bytes,
    pub media: Vec<Hash>,
    pub forum: Hash,
}

pub enum GenerationSource {
    Art(ArtSource),
    Ai(AiSource),
}

struct Reference {
    number: u64,
    text: String,
    ai: Option<String>,
    art: Option<Hash>,
    media: Vec<Hash>,
    banned: Vec<Hash>,
}

struct Source {
    art: Option<Hash>,
    media: Vec<Hash>,
    banned: Vec<Hash>,
}

pub struct PostContext<'a> {
    forum: &'a Forum,
    store: &'a Store,
    forum_id: Hash,
}

impl<'a> PostContext<'a> {
    pub fn new(forum: &'a Forum, store: &'a Store, forum_id: Hash) -> Self {
        Self {
            forum,
            store,
            forum_id,
        }
    }

    pub async fn art(
        &self,
        text: &[u8],
        media: Vec<Hash>,
        max_images: usize,
        max_context_tokens: usize,
    ) -> Result<ArtInput, DomainError> {
        let request = postpart::prompt(text)?;
        if request.is_empty() {
            return Err(DomainError::BadRequest("art prompt is empty".to_string()));
        }
        let mut budget = max_context_tokens;
        let references = self.references(text, &mut budget, max_images).await?;
        let (images, counts) = self.images(media, &references, max_images).await?;
        let prompt = art_prompt(&request, &references, &counts);
        if prompt.chars().count() > PROMPT_LIMIT {
            return Err(DomainError::BadRequest(
                "art prompt is too long".to_string(),
            ));
        }
        Ok(ArtInput { prompt, images })
    }

    pub async fn ai(
        &self,
        text: &[u8],
        media: Vec<Hash>,
        max_images: usize,
        max_context_tokens: usize,
    ) -> Result<AiInput, DomainError> {
        let request = postpart::ai_prompt(text)?;
        if request.is_empty() {
            return Err(DomainError::BadRequest("ai prompt is empty".to_string()));
        }
        let mut budget = max_context_tokens
            .checked_sub(head_frame(max_images) + tokens(&request))
            .ok_or_else(context_too_long)?;
        let references = self.references(text, &mut budget, max_images).await?;
        let (images, counts) = self.images(media, &references, max_images).await?;
        let prompt = ai_prompt(&request, &references, &counts);
        if tokens(&prompt) > max_context_tokens {
            return Err(context_too_long());
        }
        Ok(AiInput { prompt, images })
    }

    async fn references(
        &self,
        text: &[u8],
        budget: &mut usize,
        max_images: usize,
    ) -> Result<Vec<Reference>, DomainError> {
        let mut pending = postpart::replies(text)?;
        let mut seen = BTreeSet::new();
        let mut levels: Vec<Vec<Reference>> = Vec::new();
        while !pending.is_empty() {
            let mut level = Vec::new();
            let mut next = Vec::new();
            for reply in pending.drain(..) {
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
                let bytes = match post.text_hash {
                    Some(hash) => Some(self.store.get(Key::new(Kind::Text, hash)).await?),
                    None => None,
                };
                let text = match &bytes {
                    Some(bytes) => postpart::context_text(bytes)?,
                    None => String::new(),
                };
                let ai = match post.ai {
                    Some(hash) => {
                        let bytes = self.store.get(Key::new(Kind::Plaintext, hash)).await?;
                        Some(String::from_utf8_lossy(&bytes).into_owned())
                    }
                    None => None,
                };
                let cost = block_frame(post.key.number, max_images)
                    + tokens(&text)
                    + ai.as_deref().map_or(0, tokens);
                *budget = budget.checked_sub(cost).ok_or_else(context_too_long)?;
                level.push(Reference {
                    number: post.key.number,
                    text,
                    ai,
                    art: post.art,
                    media: post.media_hashes.clone(),
                    banned: post.banned_media.clone(),
                });
                if let Some(bytes) = &bytes {
                    next.extend(postpart::replies(bytes)?);
                }
            }
            levels.push(level);
            pending = next;
        }
        let mut references = Vec::new();
        for level in levels.into_iter().rev() {
            references.extend(level);
        }
        Ok(references)
    }

    async fn images(
        &self,
        media: Vec<Hash>,
        references: &[Reference],
        max_images: usize,
    ) -> Result<(Vec<Bytes>, Vec<usize>), DomainError> {
        if max_images == 0 {
            return Ok((Vec::new(), vec![0; references.len() + 1]));
        }
        let mut sources = Vec::with_capacity(references.len() + 1);
        sources.push(Source {
            art: None,
            media,
            banned: Vec::new(),
        });
        for reference in references {
            sources.push(Source {
                art: reference.art,
                media: reference.media.clone(),
                banned: reference.banned.clone(),
            });
        }
        let current = sources
            .first()
            .ok_or_else(|| DomainError::Internal("art sources are empty".to_string()))?;
        let current_images = self.count_images(&current.media).await?;
        if current_images > max_images {
            return Err(DomainError::BadRequest(format!(
                "too many images: {current_images} > {max_images}"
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
                if images.len() == max_images {
                    break;
                }
                if source.banned.contains(&hash) || !seen.insert(hash) {
                    continue;
                }
                if !self.has_thumbnail(hash).await? {
                    continue;
                }
                images.push(self.store.get(Key::new(Kind::Thumb, hash)).await?);
                counts[index] += 1;
            }
            if images.len() == max_images {
                break;
            }
        }
        Ok((images, counts))
    }

    async fn count_images(&self, hashes: &[Hash]) -> Result<usize, DomainError> {
        let mut count = 0;
        for hash in hashes {
            if self.has_thumbnail(*hash).await? {
                count += 1;
            }
        }
        Ok(count)
    }

    async fn has_thumbnail(&self, hash: Hash) -> Result<bool, DomainError> {
        let meta = self
            .store
            .metadata(Key::new(Kind::Media, hash))
            .await?
            .ok_or(DomainError::NotFound)?;
        Ok(matches!(
            meta.kind,
            MediaKind::Image { .. } | MediaKind::Video { .. }
        ))
    }
}

fn art_prompt(request: &str, references: &[Reference], counts: &[usize]) -> String {
    let mut head = String::from(ART_PREAMBLE);
    head.push_str("\n\n");
    head.push_str(IMAGES);
    head.push_str(&format!("\nrequest images: {}", counts[0]));
    let tail = format!("\n\nrequest: {request}");
    let blocks = references
        .iter()
        .enumerate()
        .map(|(index, reference)| reference_block(reference, Some(counts[index + 1])))
        .collect::<Vec<_>>();
    let context = blocks.join("\n\n");
    let mut prompt = head;
    if !context.is_empty() {
        prompt.push_str("\n\n");
        prompt.push_str(&context);
    }
    prompt.push_str(&tail);
    prompt
}

fn ai_prompt(request: &str, references: &[Reference], counts: &[usize]) -> String {
    let mut head = String::from(AI_PREAMBLE);
    head.push_str("\n\n");
    head.push_str(IMAGES);
    head.push_str(&format!("\nrequest images: {}", counts[0]));
    let tail = format!("\n\nrequest: {request}");
    let blocks = references
        .iter()
        .enumerate()
        .map(|(index, reference)| reference_block(reference, Some(counts[index + 1])))
        .collect::<Vec<_>>();
    let context = blocks.join("\n\n");
    let mut prompt = head;
    if !context.is_empty() {
        prompt.push_str("\n\n");
        prompt.push_str(&context);
    }
    prompt.push_str(&tail);
    prompt
}

fn reference_block(reference: &Reference, images: Option<usize>) -> String {
    let mut block = format!("post: {}\ntext: {}", reference.number, reference.text);
    if let Some(ai) = &reference.ai {
        block.push_str("\nai: ");
        block.push_str(ai);
    }
    if let Some(images) = images {
        block.push_str(&format!("\nimages: {images}"));
    }
    block
}
