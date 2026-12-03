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
const OPENAI_ENDPOINT: &str = "https://api.openai.com/v1";

pub struct Art {
    http: Client,
    provider: Provider,
    max_images: usize,
    context_tokens: usize,
}

enum Provider {
    Cloudflare {
        endpoint: String,
        token: String,
    },
    Runcrate {
        key: String,
        model: String,
        quality: ArtQuality,
    },
    Openai {
        key: String,
        model: String,
        quality: ArtQuality,
        size: String,
    },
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

#[derive(Serialize)]
struct ImageRequest<'a> {
    model: &'a str,
    prompt: &'a str,
    n: u32,
    size: &'a str,
    quality: &'a str,
}

#[derive(Deserialize)]
struct ImageResponse {
    data: Vec<ImageData>,
}

#[derive(Deserialize)]
struct ImageData {
    b64_json: Option<String>,
    url: Option<String>,
}

#[derive(Deserialize)]
struct ImageError {
    error: ImageErrorBody,
}

#[derive(Deserialize)]
struct ImageErrorBody {
    message: String,
}

impl Art {
    pub fn new(config: &ArtConfig) -> Result<Self, DomainError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|error| DomainError::Internal(format!("art client: {error}")))?;
        let (provider, max_images, context_tokens) = match config {
            ArtConfig::Cloudflare {
                account_id,
                api_token,
                context_tokens,
            } => (
                Provider::Cloudflare {
                    endpoint: format!(
                        "https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{CLOUDFLARE_MODEL}"
                    ),
                    token: api_token.clone(),
                },
                0,
                *context_tokens,
            ),
            ArtConfig::Runcrate {
                api_key,
                model,
                quality,
                context_tokens,
            } => (
                Provider::Runcrate {
                    key: api_key.clone(),
                    model: model.clone(),
                    quality: *quality,
                },
                0,
                *context_tokens,
            ),
            ArtConfig::Openai {
                api_key,
                model,
                quality,
                size,
                max_images,
                context_tokens,
            } => (
                Provider::Openai {
                    key: api_key.clone(),
                    model: model.clone(),
                    quality: *quality,
                    size: size.clone(),
                },
                *max_images,
                *context_tokens,
            ),
        };
        Ok(Self {
            http,
            provider,
            max_images,
            context_tokens,
        })
    }

    pub fn max_images(&self) -> usize {
        self.max_images
    }

    pub fn context_tokens(&self) -> usize {
        self.context_tokens
    }

    pub async fn generate(&self, prompt: &str, images: &[Bytes]) -> Result<Bytes, DomainError> {
        match &self.provider {
            Provider::Cloudflare { endpoint, token } => {
                if !images.is_empty() {
                    return Err(DomainError::BadRequest(
                        "art provider does not accept reference images".to_string(),
                    ));
                }
                self.cloudflare(endpoint, token, prompt).await
            }
            Provider::Runcrate {
                key,
                model,
                quality,
            } => {
                if !images.is_empty() {
                    return Err(DomainError::BadRequest(
                        "art provider does not accept reference images".to_string(),
                    ));
                }
                self.runcrate(key, model, *quality, prompt).await
            }
            Provider::Openai {
                key,
                model,
                quality,
                size,
            } => {
                self.openai(key, model, *quality, size, prompt, images)
                    .await
            }
        }
    }

    async fn cloudflare(
        &self,
        endpoint: &str,
        token: &str,
        prompt: &str,
    ) -> Result<Bytes, DomainError> {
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
            .map_err(|error| generation_error(format!("art request: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| generation_error(format!("art body: {error}")))?;
        let envelope: Envelope = serde_json::from_slice(&bytes)
            .map_err(|error| generation_error(format!("art response: {error}")))?;
        if !status.is_success() || !envelope.success {
            let mut messages = Vec::new();
            if let Some(errors) = &envelope.errors {
                for error in errors {
                    messages.push(error.message.clone());
                }
            }
            return Err(generation_error(format!(
                "art {status}: {}",
                messages.join("; ")
            )));
        }
        let image = envelope
            .result
            .ok_or_else(|| generation_error("art: empty result".to_string()))?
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
            .map_err(|error| generation_error(format!("art request: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| generation_error(format!("art body: {error}")))?;
        if !status.is_success() {
            return Err(generation_error(format!(
                "art {status}: {}",
                error_message(&bytes)
            )));
        }
        self.image(&bytes).await
    }

    async fn openai(
        &self,
        key: &str,
        model: &str,
        quality: ArtQuality,
        size: &str,
        prompt: &str,
        images: &[Bytes],
    ) -> Result<Bytes, DomainError> {
        let response = if images.is_empty() {
            let request = ImageRequest {
                model,
                prompt,
                n: 1,
                size,
                quality: quality.as_str(),
            };
            self.http
                .post(format!("{OPENAI_ENDPOINT}/images/generations"))
                .bearer_auth(key)
                .json(&request)
                .send()
                .await
        } else {
            let mut form = reqwest::multipart::Form::new()
                .text("model", model.to_string())
                .text("prompt", prompt.to_string())
                .text("n", "1")
                .text("size", size.to_string())
                .text("quality", quality.as_str().to_string());
            let field = if images.len() == 1 {
                "image"
            } else {
                "image[]"
            };
            for (index, image) in images.iter().enumerate() {
                let part = reqwest::multipart::Part::bytes(image.to_vec())
                    .file_name(format!("reference-{index}.jpg"))
                    .mime_str("image/jpeg")
                    .map_err(|error| DomainError::Internal(format!("art part: {error}")))?;
                form = form.part(field, part);
            }
            self.http
                .post(format!("{OPENAI_ENDPOINT}/images/edits"))
                .bearer_auth(key)
                .multipart(form)
                .send()
                .await
        }
        .map_err(|error| generation_error(format!("art request: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| generation_error(format!("art body: {error}")))?;
        if !status.is_success() {
            return Err(generation_error(format!(
                "art {status}: {}",
                error_message(&bytes)
            )));
        }
        self.image(&bytes).await
    }

    async fn image(&self, bytes: &[u8]) -> Result<Bytes, DomainError> {
        let envelope: ImageResponse = serde_json::from_slice(bytes)
            .map_err(|error| generation_error(format!("art response: {error}")))?;
        let image = envelope
            .data
            .into_iter()
            .next()
            .ok_or_else(|| generation_error("art: empty result".to_string()))?;
        match (image.b64_json, image.url) {
            (Some(encoded), _) => decode(&encoded),
            (None, Some(url)) if url.starts_with("data:") => decode(&url),
            (None, Some(url)) => self.download(&url).await,
            (None, None) => Err(generation_error("art: empty image".to_string())),
        }
    }

    async fn download(&self, url: &str) -> Result<Bytes, DomainError> {
        let response = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|error| generation_error(format!("art download: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| generation_error(format!("art download body: {error}")))?;
        if !status.is_success() {
            return Err(generation_error(format!("art download {status}")));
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
        .map_err(|error| generation_error(format!("art image: {error}")))?;
    Ok(Bytes::from(bytes))
}

fn generation_error(message: String) -> DomainError {
    tracing::warn!(%message, "art generation failed");
    DomainError::Generation
}

fn error_message(bytes: &[u8]) -> String {
    match serde_json::from_slice::<ImageError>(bytes) {
        Ok(error) => error.error.message,
        Err(_) => String::from_utf8_lossy(bytes).into_owned(),
    }
}
