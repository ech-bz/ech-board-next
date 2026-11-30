use std::time::Duration;

use base64::Engine;
use bytes::Bytes;
use reqwest::Client;
use serde::Deserialize;

use crate::config::ArtConfig;
use crate::error::DomainError;

const MODEL: &str = "@cf/black-forest-labs/flux-2-klein-4b";
const WIDTH: u32 = 512;
const HEIGHT: u32 = 512;

pub struct Art {
    http: Client,
    endpoint: String,
    token: String,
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

impl Art {
    pub fn new(config: &ArtConfig) -> Result<Self, DomainError> {
        Ok(Self {
            http: Client::builder()
                .timeout(Duration::from_secs(60))
                .build()
                .map_err(|error| DomainError::Internal(format!("art client: {error}")))?,
            endpoint: format!(
                "https://api.cloudflare.com/client/v4/accounts/{}/ai/run/{MODEL}",
                config.account_id
            ),
            token: config.api_token.clone(),
        })
    }

    pub async fn generate(&self, prompt: &str) -> Result<Bytes, DomainError> {
        let form = reqwest::multipart::Form::new()
            .text("prompt", prompt.to_string())
            .text("width", WIDTH.to_string())
            .text("height", HEIGHT.to_string());
        let response = self
            .http
            .post(&self.endpoint)
            .bearer_auth(&self.token)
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
        let image = match image.strip_prefix("data:") {
            Some(rest) => rest.split_once(',').map_or(rest, |(_, value)| value),
            None => image.as_str(),
        };
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(image)
            .map_err(|error| DomainError::Internal(format!("art image: {error}")))?;
        Ok(Bytes::from(bytes))
    }
}
