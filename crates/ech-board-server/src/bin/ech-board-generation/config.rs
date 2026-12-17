use std::net::SocketAddr;

use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub listen: SocketAddr,
    pub token: String,
    pub gateway: GatewayConfig,
    pub art: ArtConfig,
    pub ai: AiConfig,
    pub agi: Option<AgiConfig>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GatewayConfig {
    pub base_url: String,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AgiConfig {
    pub retrieval_url: String,
    pub answer: AiConfig,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AiConfig {
    pub model: String,
    pub max_tokens: u32,
    pub max_context_tokens: usize,
    pub max_images: usize,
    pub reasoning: AiReasoning,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiReasoning {
    None,
    Low,
    Medium,
    High,
    Max,
}

impl AiReasoning {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Max => "max",
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ArtConfig {
    pub model: String,
    pub quality: Option<ArtQuality>,
    pub size: Option<String>,
    pub max_images: usize,
    pub context_tokens: usize,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtQuality {
    Low,
    Medium,
    High,
}

impl ArtQuality {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }
}
