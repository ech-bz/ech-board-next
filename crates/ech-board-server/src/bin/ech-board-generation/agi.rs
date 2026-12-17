use std::time::Duration;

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
pub(crate) struct Hit {
    pub post_id: String,
    pub text: String,
    pub image_hash: Option<String>,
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
    ) -> Result<Vec<Hit>, DomainError> {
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
                .json()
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
