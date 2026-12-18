use std::collections::BTreeSet;
use std::time::Duration;

use bytes::Bytes;
use ech_board_program::types::Hash;
use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};

use crate::ai::Ai;
use crate::config::AgiConfig;
use crate::gateway::Gateway;
use ech_board_server::error::DomainError;

pub struct Agi {
    http: Client,
    url: Url,
    pub(crate) answer: Ai,
}

#[derive(Serialize)]
struct RetrievalRequest<'a> {
    root: String,
    question: &'a str,
    context: &'a str,
}

#[derive(Deserialize)]
pub(crate) struct ArchiveAttachment {
    pub post_id: String,
    pub image_hash: String,
}

#[derive(Deserialize)]
pub(crate) struct ArchiveEvidence {
    pub text: String,
    pub post_refs: Vec<String>,
}

#[derive(Deserialize)]
pub(crate) struct Retrieval {
    pub chunks: Vec<ArchiveEvidence>,
    pub graph: Vec<ArchiveEvidence>,
    pub attachments: Vec<ArchiveAttachment>,
}

pub(crate) fn format_references(
    answer: Bytes,
    forum: Hash,
    sources: &BTreeSet<String>,
    image_sources: &BTreeSet<String>,
) -> Bytes {
    let text = String::from_utf8_lossy(&answer);
    let forum_prefix = format!("{}/", hex::encode(forum));
    let mut formatted = String::with_capacity(text.len());
    let mut consumed = 0;
    for (start, _) in text.match_indices(['>', '/']) {
        if start < consumed {
            continue;
        }
        let rest = &text[start..];
        let marked = rest.starts_with(">>");
        if !marked
            && (!rest.starts_with('/')
                || text[..start].chars().next_back().is_some_and(|character| {
                    character.is_alphanumeric() || matches!(character, '/' | ':' | '.')
                }))
        {
            continue;
        }

        let image_path = rest.strip_prefix(">>image:");
        let (raw, allowed_sources) = if let Some(path) = image_path {
            (path, image_sources)
        } else {
            (rest.strip_prefix(">>").unwrap_or(rest), sources)
        };
        let end = raw
            .find(|character: char| {
                !character.is_ascii_alphanumeric() && !matches!(character, '/' | '#' | '-' | '_')
            })
            .unwrap_or(raw.len());
        let reference =
            raw[..end].trim_end_matches(|character: char| !character.is_ascii_alphanumeric());
        let path = reference.trim_start_matches('/');
        let path = path.strip_prefix(&forum_prefix).unwrap_or(path);
        let post_ref = path.split_once('/').and_then(|(board, post)| {
            if !marked && !post.contains('#') {
                return None;
            }
            let number = post.split_once('#').map_or(post, |(_, number)| number);
            let post_ref = format!("{board}/{number}");
            allowed_sources.contains(&post_ref).then_some(post_ref)
        });
        if post_ref.is_none()
            && image_path.is_none()
            && !(marked
                && (path.contains('/')
                    || (!path.is_empty() && path.bytes().all(|byte| byte.is_ascii_digit()))))
        {
            continue;
        }

        let before = &text[consumed..start];
        let end = start + (rest.len() - raw.len()) + reference.len();
        if let (None, Some(before_parenthesis), Some(after_parenthesis)) = (
            &post_ref,
            before.trim_end().strip_suffix('('),
            text[end..].trim_start().strip_prefix(')'),
        ) {
            formatted.push_str(before_parenthesis);
            consumed = text.len() - after_parenthesis.len();
            continue;
        }
        formatted.push_str(before);
        if let Some(post_ref) = post_ref {
            formatted.push_str(">>");
            formatted.push_str(&forum_prefix);
            formatted.push_str(&post_ref);
        }
        consumed = end;
    }
    if consumed == 0 {
        return answer;
    }
    formatted.push_str(&text[consumed..]);
    Bytes::from(formatted)
}

impl Agi {
    pub fn new(config: &AgiConfig, gateway: &Gateway) -> Result<Self, DomainError> {
        let url = Url::parse(&config.retrieval_url)
            .map_err(|error| DomainError::Internal(format!("agi retrieval URL: {error}")))?;
        if !matches!(url.scheme(), "http" | "https") || !url.has_host() {
            return Err(DomainError::Internal(
                "agi retrieval URL must be HTTP(S)".into(),
            ));
        }
        let http = Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()
            .map_err(|error| DomainError::Internal(format!("agi retrieval client: {error}")))?;
        Ok(Self {
            http,
            url,
            answer: Ai::new(&config.answer, gateway),
        })
    }

    pub(crate) async fn retrieve(
        &self,
        root: Hash,
        question: &str,
        context: &str,
    ) -> Result<Retrieval, DomainError> {
        let request = RetrievalRequest {
            root: hex::encode(root),
            question,
            context,
        };
        let result = async {
            self.http
                .post(self.url.clone())
                .json(&request)
                .send()
                .await?
                .error_for_status()?
                .json::<Retrieval>()
                .await
        }
        .await;
        result.map_err(|error| {
            tracing::warn!(%error, "agi retrieval failed");
            DomainError::Http {
                status: 503,
                message: "RAG unavailable".into(),
            }
        })
    }
}
