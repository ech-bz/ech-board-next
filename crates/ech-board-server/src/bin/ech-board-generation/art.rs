use std::time::Duration;

use base64::Engine;
use bytes::Bytes;
use reqwest::Client;
use serde::{Deserialize, Serialize};

use crate::config::ArtConfig;
use crate::gateway::Gateway;
use ech_board_server::error::DomainError;

pub struct Art {
    gateway: Gateway,
    artifacts: Client,
    config: ArtConfig,
}

#[derive(Serialize)]
struct ImageRequest<'a> {
    model: &'a str,
    prompt: &'a str,
    n: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    quality: Option<&'a str>,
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
    pub fn new(config: &ArtConfig, gateway: &Gateway) -> Result<Self, DomainError> {
        let artifacts = Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|error| generation_error(format!("art download client: {error}")))?;
        Ok(Self {
            gateway: gateway.clone(),
            artifacts,
            config: config.clone(),
        })
    }

    pub fn max_images(&self) -> usize {
        self.config.max_images
    }

    pub fn context_tokens(&self) -> usize {
        self.config.context_tokens
    }

    pub async fn generate(&self, prompt: &str, images: &[Bytes]) -> Result<Bytes, DomainError> {
        let model = &self.config.model;
        let size = self.config.size.as_deref();
        let quality = self.config.quality.map(|quality| quality.as_str());
        let request = if images.is_empty() {
            self.gateway.post("images/generations").json(&ImageRequest {
                model,
                prompt,
                n: 1,
                size,
                quality,
            })
        } else {
            let mut form = reqwest::multipart::Form::new()
                .text("model", model.clone())
                .text("prompt", prompt.to_owned())
                .text("n", "1");
            if let Some(size) = size {
                form = form.text("size", size.to_owned());
            }
            if let Some(quality) = quality {
                form = form.text("quality", quality);
            }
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
            self.gateway.post("images/edits").multipart(form)
        };
        let response = request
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
            .artifacts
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
