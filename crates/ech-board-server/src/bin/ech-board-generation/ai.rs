use std::time::Duration;

use base64::Engine;
use bytes::Bytes;
use serde::{Deserialize, Serialize};

use crate::config::{AiConfig, AiReasoning};
use crate::gateway::Gateway;
use ech_board_server::error::DomainError;

pub struct Ai {
    gateway: Gateway,
    model: String,
    max_tokens: u32,
    max_context_tokens: usize,
    max_images: usize,
    reasoning: AiReasoning,
}

#[derive(Serialize)]
struct ResponsesRequest<'a> {
    model: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    instructions: Option<&'a str>,
    input: Vec<InputMessage<'a>>,
    max_output_tokens: u32,
    store: bool,
    reasoning: Reasoning<'a>,
}

#[derive(Serialize)]
struct Reasoning<'a> {
    effort: &'a str,
}

#[derive(Serialize)]
struct InputMessage<'a> {
    role: &'a str,
    content: Vec<InputContent<'a>>,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum InputContent<'a> {
    InputText { text: &'a str },
    InputImage { image_url: String },
}

#[derive(Deserialize)]
struct ResponsesResponse {
    output: Vec<OutputItem>,
}

#[derive(Deserialize)]
struct OutputItem {
    content: Option<Vec<OutputContent>>,
}

#[derive(Deserialize)]
struct OutputContent {
    #[serde(rename = "type")]
    kind: String,
    text: Option<String>,
}

#[derive(Deserialize)]
struct ErrorBody {
    error: ErrorMessage,
}

#[derive(Deserialize)]
struct ErrorMessage {
    message: String,
}

impl Ai {
    pub fn new(config: &AiConfig, gateway: &Gateway) -> Self {
        Self {
            gateway: gateway.clone(),
            model: config.model.clone(),
            max_tokens: config.max_tokens,
            max_context_tokens: config.max_context_tokens,
            max_images: config.max_images,
            reasoning: config.reasoning,
        }
    }

    pub fn max_images(&self) -> usize {
        self.max_images
    }

    pub fn max_context_tokens(&self) -> usize {
        self.max_context_tokens
    }

    pub async fn generate(&self, prompt: &str, images: &[Bytes]) -> Result<Bytes, DomainError> {
        self.generate_with_instructions(prompt, images, None).await
    }

    pub(crate) async fn generate_with_instructions(
        &self,
        prompt: &str,
        images: &[Bytes],
        instructions: Option<&str>,
    ) -> Result<Bytes, DomainError> {
        let mut content = Vec::with_capacity(images.len() + 1);
        content.push(InputContent::InputText { text: prompt });
        for image in images {
            content.push(InputContent::InputImage {
                image_url: format!(
                    "data:image/jpeg;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(image)
                ),
            });
        }
        let request = ResponsesRequest {
            model: &self.model,
            instructions,
            input: vec![InputMessage {
                role: "user",
                content,
            }],
            max_output_tokens: self.max_tokens,
            store: false,
            reasoning: Reasoning {
                effort: self.reasoning.as_str(),
            },
        };
        let response = self
            .gateway
            .post("responses")
            .timeout(Duration::from_secs(120))
            .json(&request)
            .send()
            .await
            .map_err(|error| generation_error(format!("ai request: {error}")))?;
        let status = response.status();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| generation_error(format!("ai body: {error}")))?;
        if !status.is_success() {
            return Err(generation_error(format!(
                "ai {status}: {}",
                error_message(&bytes)
            )));
        }
        let envelope: ResponsesResponse = serde_json::from_slice(&bytes)
            .map_err(|error| generation_error(format!("ai response: {error}")))?;
        let text = envelope
            .output
            .into_iter()
            .filter_map(|item| item.content)
            .flatten()
            .filter(|content| content.kind == "output_text")
            .filter_map(|content| content.text)
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_string();
        if text.is_empty() {
            return Err(generation_error("ai: empty result".to_string()));
        }
        Ok(Bytes::from(text))
    }
}

fn generation_error(message: String) -> DomainError {
    tracing::warn!(%message, "ai generation failed");
    DomainError::Generation
}

fn error_message(bytes: &[u8]) -> String {
    match serde_json::from_slice::<ErrorBody>(bytes) {
        Ok(error) => error.error.message,
        Err(_) => String::from_utf8_lossy(bytes).into_owned(),
    }
}
