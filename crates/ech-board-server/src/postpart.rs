use ech_board_program::context::GenerationRequest;
use ech_board_program::entity::Poll;
use ech_board_program::types::Hash;
use serde::Deserialize;

use crate::error::DomainError;

type ThreadArgs = (
    Option<Hash>,
    Option<Hash>,
    Vec<Hash>,
    Option<Hash>,
    Option<Poll>,
    bool,
);
type PostArgs = (Option<Hash>, Vec<Hash>, Option<Hash>, Option<Poll>);

#[allow(dead_code)]
#[derive(Deserialize)]
enum PostPart {
    Plain(String),
    Bold(Vec<PostPart>),
    Italic(Vec<PostPart>),
    Code(String),
    ReplyTo {
        forum: Hash,
        board: String,
        post: u64,
    },
    Secret {
        data_nonce: [u8; 12],
        data_ct: Vec<u8>,
        encrypted_keys: Vec<EncryptedKey>,
    },
    Underline(Vec<PostPart>),
    Overline(Vec<PostPart>),
    Spoiler(Vec<PostPart>),
    Strike(Vec<PostPart>),
    Sup(Vec<PostPart>),
    Sub(Vec<PostPart>),
    Link {
        url: String,
        children: Vec<PostPart>,
    },
    Fold {
        title: String,
        children: Vec<PostPart>,
    },
}

#[allow(dead_code)]
#[derive(Deserialize)]
struct EncryptedKey {
    nonce: [u8; 12],
    ct: [u8; 32],
    tag: [u8; 16],
}

pub struct Reply {
    pub forum: Hash,
    pub board: String,
    pub post: u64,
}

#[derive(Default)]
pub struct Expected {
    pub keys: std::collections::BTreeSet<crate::content::Key>,
}

impl Expected {
    fn add(&mut self, kind: crate::content::Kind, hashes: impl IntoIterator<Item = Hash>) {
        self.keys.extend(
            hashes
                .into_iter()
                .map(|hash| crate::content::Key::new(kind, hash)),
        );
    }
}

pub fn expected(function: &str, args: &[u8]) -> Expected {
    decode_expected(function, args).unwrap_or_default()
}

struct PostContentArgs {
    topic: Option<Hash>,
    text: Option<Hash>,
    media: Vec<Hash>,
    name: Option<Hash>,
    poll: Option<Poll>,
}

pub fn creates_post(function: &str) -> bool {
    matches!(function, "post.create_v2" | "thread.create_v2")
}

fn post_content_args(function: &str, args: &[u8]) -> Option<Result<PostContentArgs, bcs::Error>> {
    Some(match function {
        "post.create_v2" => bcs::from_bytes::<PostArgs>(args.get(64..)?).map(
            |(text, media, name, poll)| PostContentArgs {
                topic: None,
                text,
                media,
                name,
                poll,
            },
        ),
        "thread.create_v2" => bcs::from_bytes::<ThreadArgs>(args.get(32..)?).map(
            |(topic, text, media, name, poll, _)| PostContentArgs {
                topic,
                text,
                media,
                name,
                poll,
            },
        ),
        _ => return None,
    })
}

fn decode_expected(function: &str, args: &[u8]) -> Option<Expected> {
    use crate::content::Kind;

    let rest = args.get(32..)?;
    let mut expected = Expected::default();
    if let Some(fields) = post_content_args(function, args) {
        let fields = fields.ok()?;
        expected.add(Kind::Text, fields.text);
        expected.add(Kind::Plaintext, fields.topic.into_iter().chain(fields.name));
        if let Some(poll) = fields.poll {
            expected.add(Kind::Plaintext, [poll.title_hash]);
            expected.add(Kind::Plaintext, poll.choices.into_iter().map(|(hash, _)| hash));
        }
        expected.add(Kind::Media, fields.media);
        return Some(expected);
    }
    match function {
        "post.set_text" => {
            let (text,): (Option<Hash>,) = bcs::from_bytes(rest).ok()?;
            expected.add(Kind::Text, text);
        }
        "forum.set_title" => {
            let (hash,): (Hash,) = bcs::from_bytes(rest).ok()?;
            expected.add(Kind::Plaintext, [hash]);
        }
        "board.create" => {
            let (_, hash): (String, Option<Hash>) = bcs::from_bytes(rest).ok()?;
            expected.add(Kind::Plaintext, hash);
        }
        "board.set_description" | "thread.set_topic" | "post.set_mod_note" => {
            let (hash,): (Option<Hash>,) = bcs::from_bytes(rest).ok()?;
            expected.add(Kind::Plaintext, hash);
        }
        "board.set_reactions" => {
            let (hashes,): (Vec<Hash>,) = bcs::from_bytes(rest).ok()?;
            expected.add(Kind::Reaction, hashes);
        }
        "forum.ban" | "board.ban" | "thread.ban" => {
            let (_, reason, _): (Hash, Option<Hash>, Option<u64>) = bcs::from_bytes(rest).ok()?;
            expected.add(Kind::Plaintext, reason);
        }
        _ => {}
    }
    Some(expected)
}

fn is_separator(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\r' | '\x0C' | '\x0B')
}

pub fn generation(bytes: &[u8]) -> Result<Option<GenerationRequest>, DomainError> {
    let parts: Vec<PostPart> = bcs::from_bytes(bytes)?;
    let mut commands = [
        ("@art", GenerationRequest::Art),
        ("@ai", GenerationRequest::Ai),
        ("@agi", GenerationRequest::Agi),
    ]
    .into_iter()
    .filter_map(|(name, request)| find_command(&parts, name).then_some(request));
    let generation = commands.next();
    if commands.next().is_some() {
        return Err(DomainError::BadRequest(
            "use only one generation command per post".into(),
        ));
    }
    Ok(generation)
}

fn find_command(parts: &[PostPart], name: &str) -> bool {
    parts.iter().any(|part| match part {
        PostPart::Plain(value) => value.split(is_separator).any(|word| word == name),
        PostPart::Bold(children)
        | PostPart::Italic(children)
        | PostPart::Underline(children)
        | PostPart::Overline(children)
        | PostPart::Spoiler(children)
        | PostPart::Strike(children)
        | PostPart::Sup(children)
        | PostPart::Sub(children)
        | PostPart::Fold { children, .. } => find_command(children, name),
        PostPart::Code(_)
        | PostPart::Secret { .. }
        | PostPart::ReplyTo { .. }
        | PostPart::Link { .. } => false,
    })
}

pub fn prompt(bytes: &[u8], command: &str) -> Result<String, bcs::Error> {
    let text = context_text(bytes)?;
    if strip_command(&text, command).trim().is_empty() {
        return Ok(String::new());
    }
    Ok(text.trim().to_string())
}

pub fn context_text(bytes: &[u8]) -> Result<String, bcs::Error> {
    let parts: Vec<PostPart> = bcs::from_bytes(bytes)?;
    let mut text = String::new();
    render(&parts, &mut text);
    Ok(text)
}

fn render(parts: &[PostPart], text: &mut String) {
    for part in parts {
        match part {
            PostPart::Plain(value) | PostPart::Code(value) => text.push_str(value),
            PostPart::ReplyTo { post, .. } => {
                text.push_str(">>");
                text.push_str(&post.to_string());
            }
            PostPart::Bold(children)
            | PostPart::Italic(children)
            | PostPart::Underline(children)
            | PostPart::Overline(children)
            | PostPart::Spoiler(children)
            | PostPart::Strike(children)
            | PostPart::Sup(children)
            | PostPart::Sub(children)
            | PostPart::Link { children, .. } => render(children, text),
            PostPart::Fold { title, children } => {
                text.push_str(title);
                text.push('\n');
                render(children, text);
            }
            PostPart::Secret { .. } => {}
        }
    }
}

fn strip_command(text: &str, name: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    while let Some(offset) = text[index..].find(name) {
        let start = index + offset;
        let end = start + name.len();
        let standalone = text[..start].chars().next_back().map_or(true, is_separator)
            && text[end..].chars().next().map_or(true, is_separator);
        let keep = if standalone { start } else { end };
        out.push_str(&text[index..keep]);
        index = end;
    }
    out.push_str(&text[index..]);
    out
}

pub fn replies(bytes: &[u8]) -> Result<Vec<Reply>, bcs::Error> {
    let parts: Vec<PostPart> = bcs::from_bytes(bytes)?;
    let mut replies = Vec::new();
    collect_replies(&parts, &mut replies);
    Ok(replies)
}

fn collect_replies(parts: &[PostPart], replies: &mut Vec<Reply>) {
    for part in parts {
        match part {
            PostPart::ReplyTo { forum, board, post } => replies.push(Reply {
                forum: *forum,
                board: board.clone(),
                post: *post,
            }),
            PostPart::Bold(children)
            | PostPart::Italic(children)
            | PostPart::Underline(children)
            | PostPart::Overline(children)
            | PostPart::Spoiler(children)
            | PostPart::Strike(children)
            | PostPart::Sup(children)
            | PostPart::Sub(children)
            | PostPart::Fold { children, .. }
            | PostPart::Link { children, .. } => collect_replies(children, replies),
            PostPart::Plain(_) | PostPart::Code(_) | PostPart::Secret { .. } => {}
        }
    }
}

pub fn media_hashes(function: &str, args: &[u8]) -> Option<Result<Vec<Hash>, bcs::Error>> {
    post_content_args(function, args).map(|fields| fields.map(|fields| fields.media))
}

pub fn validate(bytes: &[u8]) -> bool {
    bcs::from_bytes::<Vec<PostPart>>(bytes).is_ok()
}

pub fn requests_postcount(bytes: &[u8]) -> Result<bool, bcs::Error> {
    let mut parts: Vec<PostPart> = bcs::from_bytes(bytes)?;
    while let Some(part) = parts.pop() {
        match part {
            PostPart::Plain(text) => {
                if text
                    .split_ascii_whitespace()
                    .any(|word| word == "/postcount")
                {
                    return Ok(true);
                }
            }
            PostPart::Bold(children)
            | PostPart::Italic(children)
            | PostPart::Underline(children)
            | PostPart::Overline(children)
            | PostPart::Spoiler(children)
            | PostPart::Strike(children)
            | PostPart::Sup(children)
            | PostPart::Sub(children)
            | PostPart::Fold { children, .. } => parts.extend(children),
            PostPart::Code(_)
            | PostPart::Secret { .. }
            | PostPart::ReplyTo { .. }
            | PostPart::Link { .. } => {}
        }
    }
    Ok(false)
}
