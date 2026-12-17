use std::time::Duration;

use actix_web::{http::header, HttpRequest};
use bytes::Bytes;
use ech_board_program::context::GenerationRequest;
use ech_board_program::types::Hash;
use ech_db_protocol::id::Txid;
use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};

use crate::config::GenerationConfig;
use crate::error::DomainError;

pub const BCS: &str = "application/octet-stream";
pub const REQUEST_LIMIT: usize = 200 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
pub struct Generate {
    pub txid: Txid,
    pub forum: Hash,
    pub program: Txid,
    pub kind: GenerationRequest,
    pub text_hash: Hash,
    pub media: Vec<Hash>,
}

#[derive(Serialize, Deserialize)]
pub struct Failure {
    pub message: String,
}

pub struct Generator {
    http: Client,
    url: Url,
    token: String,
}

impl Generator {
    pub fn new(config: &GenerationConfig) -> Result<Self, DomainError> {
        Ok(Self {
            http: client(Duration::from_secs(300))?,
            url: http_url(&config.url)?.join("/generate").map_err(internal)?,
            token: bearer(&config.token)?,
        })
    }

    pub async fn generate(&self, input: &Generate) -> Result<Bytes, DomainError> {
        let response = self
            .http
            .post(self.url.clone())
            .header(reqwest::header::AUTHORIZATION, &self.token)
            .header(reqwest::header::CONTENT_TYPE, BCS)
            .body(bcs::to_bytes(input)?)
            .send()
            .await
            .map_err(unavailable)?;
        match response.status().as_u16() {
            200 => response.bytes().await.map_err(unavailable),
            400 => Err(DomainError::BadRequest(
                response
                    .json::<Failure>()
                    .await
                    .map_err(unavailable)?
                    .message,
            )),
            503 => Err(DomainError::Http {
                status: 503,
                message: response
                    .json::<Failure>()
                    .await
                    .map_err(unavailable)?
                    .message,
            }),
            status => {
                tracing::warn!(status, txid = %input.txid, "generation service rejected request");
                Err(DomainError::Generation)
            }
        }
    }
}

pub fn client(timeout: Duration) -> Result<Client, DomainError> {
    Client::builder()
        .timeout(timeout)
        .redirect(Policy::none())
        .build()
        .map_err(internal)
}

pub fn http_url(value: &str) -> Result<Url, DomainError> {
    let url = Url::parse(value).map_err(internal)?;
    if !matches!(url.scheme(), "http" | "https") || !url.has_host() {
        return Err(DomainError::Internal(
            "generation URL must be HTTP(S)".into(),
        ));
    }
    Ok(url)
}

pub fn bearer(token: &str) -> Result<String, DomainError> {
    if token.trim().is_empty() || token.bytes().any(|byte| !byte.is_ascii_graphic()) {
        return Err(DomainError::Internal(
            "invalid generation service token".into(),
        ));
    }
    Ok(format!("Bearer {token}"))
}

pub fn authorize(request: &HttpRequest, token: &str) -> Result<(), DomainError> {
    if request
        .headers()
        .get(header::AUTHORIZATION)
        .map(|value| value.as_bytes())
        != Some(token.as_bytes())
    {
        return Err(DomainError::Http {
            status: 401,
            message: "Unauthorized".into(),
        });
    }
    Ok(())
}

fn internal(error: impl std::fmt::Display) -> DomainError {
    DomainError::Internal(format!("generation connection: {error}"))
}

fn unavailable(error: reqwest::Error) -> DomainError {
    tracing::warn!(%error, "generation service unavailable");
    DomainError::Http {
        status: 503,
        message: "Generation service unavailable".into(),
    }
}
