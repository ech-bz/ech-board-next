use std::time::Duration;

use base64::Engine;
use bytes::Bytes;
use reqwest::Client;
use serde::{Deserialize, Serialize};

use crate::config::{ArtConfig, ArtQuality};
use crate::error::DomainError;

const CLOUDFLARE_MODEL: &str = "@cf/black-forest-labs/flux-2-klein-4b";
const CLOUDFLARE_WIDTH: u32 = 512;
const CLOUDFLARE_HEIGHT: u32 = 512;
const RUNCRATE_ENDPOINT: &str = "https://api.runcrate.ai/v1/images/generations";

pub struct Art {
    http: Client,
    provider: Provider,
}

enum Provider {
    Cloudflare { endpoint: String, token: String },
    Runcrate { key: String, model: String, quality: ArtQuality },
}

#[derive(Deserialize)]
struct Envelope {
    result: Option<ResultBody>,
    success: bool,
    errors: Option<Vec<ApiError>>,
}

#[derive(Deserialize)]
struct ResultBody {
    image: String,
}

#[derive(Deserialize)]
struct ApiError {
    message: String,
}

#[derive(Serialize)]
struct RuncrateRequest<'a> {
    model: &'a str,
    prompt: &'a str,
    n: u32,
    quality: &'a str,
}

#[derive(Deserialize)]
struct RuncrateResponse {
    data: Vec<RuncrateImage>,
}

#[derive(Deserialize)]
struct RuncrateImage {
    b64_json: Option<String>,
    url: Option<String>,
}

#[derive(Deserialize)]
struct RuncrateError {
    error: RuncrateErrorBody,
}

#[derive(Deserialize)]
struct RuncrateErrorBody {
    message: String,
}

impl Art {
    pub fn new(config: &ArtConfig) -> Result<Self, DomainError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|error| DomainError::Internal(format!("art client: {error}")))?;
        let provider = match config {
            ArtConfig::Cloudflare {
                account_id,
                api_token,
            } => Provider::Cloudflare {
                endpoint: format!(
                    "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{CLOUDFLARE_MODEL}"
                ),
                token: api_token.clone(),
            },
            ArtConfig::Runcrate {
                api_key,
                model,
                quality,
            } => Provider::Runcrate {
                key: api_key.clone(),
                model: model.clone(),
                quality: *quality,
            },
        };
        Ok(Self { http, provider })
    }

    pub async fn generate(&self, prompt: &str) -> Result<Bytes, DomainError> {
        match &self.provider {
            Provider::Cloudflare { endpoint, token } => self.cloudflare(endpoint, token, prompt).await,
            Provider::Runcrate {
                key,
                model,
                quality,
            } => self.runcrate(key, model, *quality, prompt).await,
        }
    }

    async fn cloudflare(&self, endpoint: &str, token: &str, prompt: &str) -> Result<Bytes, DomainError> {
        let form = reqwest::multipart::Form::new()
            .text("prompt", prompt.to_string())
            .text("width", CLOUDFLARE_WIDTH.to_string())
            .text("height", CLOUDFLARE_HEIGHT.to_string());
        let response = self
            .http
            .post(endpoint)
            .bearer_auth(token)
            .multipart(form)
            .send()
            .await
            .map_err(|error| DomainError::Internal(format!("art request: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| DomainError::Internal(format!("art body: {error}")))?;
        let envelope: Envelope = serde_json::from_slice(&bytes)
            .map_err(|error| DomainError::Internal(format!("art response: {error}")))?;
        if !status.is_success() || !envelope.success {
            let mut messages = Vec::new();
            if let Some(errors) = &envelope.errors {
                for error in errors {
                    messages.push(error.message.clone());
                }
            }
            return Err(DomainError::Internal(format!(
                "art {status}: {}",
                messages.join("; ")
            )));
        }
        let image = envelope
            .result
            .ok_or_else(|| DomainError::Internal("art: empty result".to_string()))?
            .image;
        decode(&image)
    }

    async fn runcrate(
        &self,
        key: &str,
        model: &str,
        quality: ArtQuality,
        prompt: &str,
    ) -> Result<Bytes, DomainError> {
        let request = RuncrateRequest {
            model,
            prompt,
            n: 1,
            quality: quality.as_str(),
        };
        let response = self
            .http
            .post(RUNCRATE_ENDPOINT)
            .bearer_auth(key)
            .json(&request)
            .send()
            .await
            .map_err(|error| DomainError::Internal(format!("art request: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| DomainError::Internal(format!("art body: {error}")))?;
        if !status.is_success() {
            return Err(DomainError::Internal(format!(
                "art {status}: {}",
                error_message(&bytes)
            )));
        }
        let envelope: RuncrateResponse = serde_json::from_slice(&bytes)
            .map_err(|error| DomainError::Internal(format!("art response: {error}")))?;
        let image = envelope
            .data
            .into_iter()
            .next()
            .ok_or_else(|| DomainError::Internal("art: empty result".to_string()))?;
        match (image.b64_json, image.url) {
            (Some(encoded), _) => decode(&encoded),
            (None, Some(url)) if url.starts_with("data:") => decode(&url),
            (None, Some(url)) => self.download(&url).await,
            (None, None) => Err(DomainError::Internal("art: empty image".to_string())),
        }
    }

    async fn download(&self, url: &str) -> Result<Bytes, DomainError> {
        let response = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|error| DomainError::Internal(format!("art download: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| DomainError::Internal(format!("art download body: {error}")))?;
        if !status.is_success() {
            return Err(DomainError::Internal(format!("art download {status}")));
        }
        Ok(bytes)
    }
}

fn decode(image: &str) -> Result<Bytes, DomainError> {
    let image = match image.strip_prefix("data:") {
        Some(rest) => rest.split_once(',').map_or(rest, |(_, value)| value),
        None => image,
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(image)
        .map_err(|error| DomainError::Internal(format!("art image: {error}")))?;
    Ok(Bytes::from(bytes))
}

fn error_message(bytes: &[u8]) -> String {
    match serde_json::from_slice::<RuncrateError>(bytes) {
        Ok(error) => error.error.message,
        Err(_) => String::from_utf8_lossy(bytes).into_owned(),
    }
}
